import type {
  AuditConfig,
  AuditResult,
  CallEnvelope,
  CompiledPolicy,
  InvariantReport,
  InvariantResult,
  QueueStats,
  Report,
} from "../types";
import { containsPii, groundQuote, redactPii } from "../canonical";
import { auditEnvelope, engineConfigHash } from "../audit/batch";
import { fixedJudge } from "../audit/judge";
import { auditStream } from "../audit/stream";
import { buildReport, verifyReport } from "../evidence/chain";
import { BoundedQueue } from "../queue/bounded";
import type { AppendOnlyJsonl } from "../storage/append-log";
import { DialGateway } from "../ingest/dial";
import { INVARIANTS } from "./catalog";

export interface RuntimeInvariantInput {
  calls: CallEnvelope[];
  audits: AuditResult[];
  policy: CompiledPolicy;
  config: AuditConfig;
  report?: Report;
  streamEquivalent?: boolean;
  queue?: QueueStats;
  p99Ms?: number;
  telemetry?: string;
  duplicateIngest?: number;
  latencyBudgetMs?: number;
}

function result(
  id: InvariantResult["id"],
  ok: boolean,
  detail: string,
  measured?: number | string | null,
  budget?: number | string | null,
): InvariantResult {
  const definition = INVARIANTS.find((entry) => entry.id === id);
  return {
    id,
    title: definition?.title ?? id,
    ok,
    detail,
    measured: measured ?? null,
    budget: budget ?? null,
  };
}

export async function evaluateRuntimeInvariants(
  input: RuntimeInvariantInput,
): Promise<InvariantReport> {
  const results: InvariantResult[] = [];
  const completed = input.calls.filter((call) => call.status === "completed");
  const callById = new Map(input.calls.map((call) => [call.id, call]));
  const auditIds = input.audits.map((audit) => audit.callId);
  const uniqueAuditIds = new Set(auditIds);
  const missing = completed.filter((call) => !uniqueAuditIds.has(call.id));
  const duplicateAudits = auditIds.length - uniqueAuditIds.size;
  results.push(
    result(
      "I1",
      missing.length === 0 && duplicateAudits === 0 && (input.duplicateIngest ?? 0) === 0,
      missing.length === 0 && duplicateAudits === 0
        ? `${completed.length} completed calls, ${uniqueAuditIds.size} audits, zero duplicate audits`
        : `${missing.length} missing audits, ${duplicateAudits} duplicate audits, ${input.duplicateIngest ?? 0} duplicate ingests`,
      `${uniqueAuditIds.size}/${completed.length}`,
      "1 audit per call",
    ),
  );

  let ungrounded = 0;
  for (const audit of input.audits) {
    const call = callById.get(audit.callId);
    if (!call) continue;
    for (const finding of audit.findings) {
      if (!finding.grounded || !groundQuote(finding.quote, call.turns).ok) ungrounded += 1;
    }
  }
  results.push(
    result(
      "I2",
      ungrounded === 0,
      ungrounded === 0 ? "every emitted finding is grounded in a single agent turn" : `${ungrounded} ungrounded findings emitted`,
      ungrounded,
      0,
    ),
  );

  let deterministic = true;
  for (const call of completed.slice(0, 20)) {
    const a = await auditEnvelope(call, input.policy, { ...input.config, judgeMode: "null" });
    const b = await auditEnvelope(call, input.policy, { ...input.config, judgeMode: "null" });
    if (a.findingsHash !== b.findingsHash) {
      deterministic = false;
      break;
    }
  }
  results.push(
    result(
      "I3",
      deterministic,
      deterministic ? "deterministic tier reproduced the same findings hash on a 20-call sample" : "deterministic tier diverged on a repeat run",
    ),
  );

  const callForJudge = completed[0];
  let judgeFailureOk = true;
  let judgeDetail = "no completed call available to test degradation";
  if (callForJudge) {
    const degradedAudit = await auditEnvelope(
      callForJudge,
      input.policy,
      { ...input.config, judgeMode: "openai-compatible", riskThreshold: 0, semanticSampleRate: 1 },
      fixedJudge(null, "degraded"),
    );
    judgeFailureOk = degradedAudit.judged && degradedAudit.degraded;
    judgeDetail = judgeFailureOk
      ? "malformed/timeout judge degraded cleanly and the deterministic audit completed"
      : "judge failure did not degrade cleanly";
  }
  results.push(result("I4", judgeFailureOk, judgeDetail));

  const dials = new DialGateway();
  dials.trip("invariant-campaign", "critical finding in invariant harness");
  const postTrip = dials.dial("invariant-campaign");
  const postPause = dials.postPauseDials();
  results.push(
    result(
      "I5",
      !postTrip.allowed && postPause === 0,
      !postTrip.allowed ? "dial denied after breaker trip; zero post-pause dials" : "dial was allowed after breaker trip",
      postPause,
      0,
    ),
  );

  let evidenceOk = true;
  let evidenceDetail = "no report supplied";
  if (completed.length > 0) {
    try {
      const campaignId = completed[0].campaignId ?? "invariant";
      const subset = completed
        .filter((call) => (call.campaignId ?? "invariant") === campaignId)
        .slice(0, Math.min(25, completed.length));
      const subsetAudits = input.audits.filter((audit) =>
        subset.some((call) => call.id === audit.callId),
      );
      const report =
        input.report ??
        buildReport({
          campaignId: subset[0].campaignId ?? "invariant",
          calls: subset,
          audits: subsetAudits,
          policy: input.policy,
          engineConfigHash: engineConfigHash(input.policy, input.config),
          now: input.config.now,
        });
      const verified = verifyReport(report, subset, subsetAudits);
      const tampered = subset.map((call, index) =>
        index === 0
          ? {
              ...call,
              turns: call.turns.map((turn, turnIndex) =>
                turnIndex === 0 ? { ...turn, text: `${turn.text} [tampered]` } : turn,
              ),
            }
          : call,
      );
      const tamperedResult = verifyReport(report, tampered, subsetAudits);
      evidenceOk = verified.ok && !tamperedResult.ok;
      evidenceDetail = evidenceOk
        ? "report verified and transcript tampering was detected"
        : `verification=${verified.ok}, tamperDetected=${!tamperedResult.ok}`;
    } catch (error) {
      evidenceOk = false;
      evidenceDetail = `evidence check failed: ${(error as Error).message}`;
    }
  }
  results.push(result("I6", evidenceOk, evidenceDetail));

  const canary = "Call +919876543210 or email canary@example.com";
  const redacted = redactPii(canary);
  const telemetryClean = !containsPii(redacted) && !containsPii(input.telemetry ?? "");
  results.push(
    result(
      "I7",
      telemetryClean,
      telemetryClean ? "PII canary was redacted and telemetry contains no raw phone/email" : "PII canary survived redaction",
    ),
  );

  let streamOk = input.streamEquivalent ?? false;
  let streamDetail = "stream equivalence not supplied";
  if (completed[0]) {
    const streamed = await auditStream(
      {
        id: completed[0].id,
        provider: completed[0].provider,
        agentId: completed[0].agentId,
        campaignId: completed[0].campaignId,
        contactRef: completed[0].contactRef,
        startedAt: completed[0].startedAt,
        recordingUrl: completed[0].recordingUrl,
        metadata: completed[0].metadata,
      },
      completed[0].turns,
      input.policy,
      { ...input.config, judgeMode: "null" },
    );
    streamOk = streamed.equivalent;
    streamDetail = streamOk ? "streaming finalize matched batch audit" : "streaming and batch hashes diverged";
  }
  results.push(result("I8", streamOk, streamDetail));

  let queueOk = true;
  let queueDetail = "queue stats not supplied";
  if (input.queue) {
    queueOk = input.queue.dropped === 0;
    queueDetail = `dropped=${input.queue.dropped}, rejected=${input.queue.rejected}, spooled=${input.queue.spooled}`;
  } else {
    const memorySpool = {
      append: async () => undefined,
    } as unknown as AppendOnlyJsonl<number>;
    const queue = new BoundedQueue<number>(1, memorySpool);
    await queue.enqueue(1);
    const overflow = await queue.enqueue(2);
    const stats = queue.stats();
    queueOk = stats.dropped === 0 && overflow.backpressured && stats.spooled === 1;
    queueDetail = `dropped=${stats.dropped}, backpressured=${overflow.backpressured}, spooled=${stats.spooled}`;
  }
  results.push(result("I9", queueOk, queueDetail));

  const budget = input.latencyBudgetMs ?? 100;
  const p99 = input.p99Ms ?? 0;
  results.push(
    result(
      "I10",
      p99 > 0 && p99 <= budget,
      p99 > 0 ? `deterministic p99 ${p99.toFixed(2)} ms per call against a ${budget} ms budget` : "latency not measured",
      p99,
      budget,
    ),
  );

  return {
    generatedAt: new Date().toISOString(),
    ok: results.every((entry) => entry.ok),
    policyHash: input.policy.packHash,
    engineConfigHash: engineConfigHash(input.policy, input.config),
    results,
  };
}

export function assertInvariants(report: InvariantReport): void {
  const failures = report.results.filter((entry) => !entry.ok);
  if (failures.length > 0) {
    throw new Error(
      `invariant violation: ${failures.map((entry) => `${entry.id} ${entry.detail}`).join("; ")}`,
    );
  }
}
