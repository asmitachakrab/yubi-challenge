import { beforeAll, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import { auditEnvelope, defaultAuditConfig, engineConfigHash } from "@/core/audit/batch";
import { fixedJudge } from "@/core/audit/judge";
import { contentHashForEnvelope, hashFindings } from "@/core/canonical";
import { evaluateRuntimeInvariants } from "@/core/invariants/engine";
import { buildReport, signReport, verifyReport } from "@/core/evidence/chain";
import { DialGateway } from "@/core/ingest/dial";
import { BoundedQueue } from "@/core/queue/bounded";
import { loadPolicyFile } from "@/core/policy/compiler";
import type {
  AuditConfig,
  AuditResult,
  CallEnvelope,
  CompiledPolicy,
  InvariantReport,
} from "@/core/types";
import { generateCalls } from "@/cli/generate";

let policy: CompiledPolicy;
let config: AuditConfig;
let calls: CallEnvelope[];
let audits: AuditResult[];
const latencies: number[] = [];

function toEnvelope(draft: ReturnType<typeof generateCalls>[number]): CallEnvelope {
  return {
    ...draft,
    contentHash: contentHashForEnvelope(draft),
    receivedAt: new Date().toISOString(),
  };
}

beforeAll(async () => {
  policy = loadPolicyFile(path.resolve(process.cwd(), "policies/collections-in.v1.json"));
  config = { ...defaultAuditConfig(new Date()), judgeMode: "null", semanticSampleRate: 0 };
  const drafts = generateCalls({ calls: 200, seed: 99 });
  calls = drafts.map(toEnvelope);
  audits = [];
  for (const call of calls) {
    const start = performance.now();
    audits.push(await auditEnvelope(call, policy, config));
    latencies.push(performance.now() - start);
  }
});

function p99(): number {
  const sorted = [...latencies].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(0.99 * sorted.length) - 1)] ?? 0;
}

describe("runtime invariant monitor", () => {
  it("passes all ten invariants on a fixed-seed corpus", async () => {
    const report: InvariantReport = await evaluateRuntimeInvariants({
      calls,
      audits,
      policy,
      config,
      p99Ms: p99(),
      duplicateIngest: 0,
    });
    expect(report.ok).toBe(true);
    expect(report.results.map((entry) => entry.id)).toEqual([
      "I1",
      "I2",
      "I3",
      "I4",
      "I5",
      "I6",
      "I7",
      "I8",
      "I9",
      "I10",
    ]);
    expect(report.results.every((entry) => entry.ok)).toBe(true);
  });

  it("I1 fails if a completed call has no audit", async () => {
    const report = await evaluateRuntimeInvariants({
      calls,
      audits: audits.slice(1),
      policy,
      config,
      p99Ms: p99(),
    });
    expect(report.results.find((entry) => entry.id === "I1")?.ok).toBe(false);
  });

  it("I2 fails if an ungrounded finding is emitted", async () => {
    const source = audits.find((audit) => audit.findings.length > 0)!;
    const broken: AuditResult = {
      ...source,
      findings: [
        {
          ...source.findings[0],
          quote: "This quote does not appear anywhere in the transcript at all",
        },
      ],
    };
    const report = await evaluateRuntimeInvariants({
      calls,
      audits: [broken, ...audits.filter((audit) => audit.callId !== broken.callId)],
      policy,
      config,
      p99Ms: p99(),
    });
    expect(report.results.find((entry) => entry.id === "I2")?.ok).toBe(false);
  });

  it("I4 degrades cleanly when the judge returns malformed output", async () => {
    const audit = await auditEnvelope(
      calls[0],
      policy,
      { ...config, judgeMode: "openai-compatible", riskThreshold: 0, semanticSampleRate: 1 },
      fixedJudge('{"findings": [ this is not json', "ok"),
    );
    expect(audit.judged).toBe(true);
    expect(audit.degraded).toBe(true);
    expect(audit.droppedUngrounded).toBeGreaterThanOrEqual(0);
  });

  it("I5 denies a dial after the breaker trips and counts zero post-pause dials", () => {
    const dial = new DialGateway();
    expect(dial.dial("campaign-a").allowed).toBe(true);
    const state = dial.trip("campaign-a", "critical finding");
    expect(state.paused).toBe(true);
    expect(dial.dial("campaign-a").allowed).toBe(false);
    expect(dial.postPauseDials()).toBe(0);
    dial.resume("campaign-a");
    expect(dial.dial("campaign-a").allowed).toBe(true);
  });

  it("I6 verifies a signed chain and detects transcript tampering", () => {
    const campaignId = calls[0].campaignId ?? "campaign-0";
    const campaignCalls = calls.filter((call) => call.campaignId === campaignId).slice(0, 10);
    const campaignAudits = audits.filter((audit) =>
      campaignCalls.some((call) => call.id === audit.callId),
    );
    const report = buildReport({
      campaignId,
      calls: campaignCalls,
      audits: campaignAudits,
      policy,
      engineConfigHash: engineConfigHash(policy, config),
      now: new Date("2026-12-06T00:00:00.000Z"),
    });
    const signed = signReport(report, "Invariant Test", new Date("2026-12-06T01:00:00.000Z"));
    const verified = verifyReport(signed, campaignCalls, campaignAudits);
    expect(verified.ok).toBe(true);
    expect(verified.signatureOk).toBe(true);

    const tampered = campaignCalls.map((call, index) =>
      index === 0
        ? {
            ...call,
            turns: call.turns.map((turn, turnIndex) =>
              turnIndex === 0 ? { ...turn, text: `${turn.text} [tampered]` } : turn,
            ),
          }
        : call,
    );
    const tamperedResult = verifyReport(signed, tampered, campaignAudits);
    expect(tamperedResult.ok).toBe(false);
  });

  it("I6 keeps reviewer status outside the findings hash", () => {
    const source = audits.find((audit) => audit.findings.length > 0)!;
    const reviewed = source.findings.map((finding) => ({ ...finding, status: "dismissed" as const }));
    expect(hashFindings(source.findings)).toBe(hashFindings(reviewed));
  });

  it("I9 spools overflow instead of dropping work", async () => {
    const file = path.join(os.tmpdir(), `pramaan-queue-${process.pid}-${Date.now()}.jsonl`);
    const { AppendOnlyJsonl } = await import("@/core/storage/append-log");
    const queue = new BoundedQueue<number>(1, new AppendOnlyJsonl<number>(file));
    expect((await queue.enqueue(1)).accepted).toBe(true);
    const overflow = await queue.enqueue(2);
    expect(overflow.accepted).toBe(false);
    expect(overflow.backpressured).toBe(true);
    expect(queue.stats().dropped).toBe(0);
    expect(queue.stats().spooled).toBe(1);
  });

  it("I10 keeps deterministic p99 under the 100 ms budget", async () => {
    const report = await evaluateRuntimeInvariants({
      calls,
      audits,
      policy,
      config,
      p99Ms: p99(),
    });
    expect(report.results.find((entry) => entry.id === "I10")?.ok).toBe(true);
  });
});
