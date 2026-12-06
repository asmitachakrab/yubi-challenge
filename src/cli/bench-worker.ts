import { parentPort, workerData } from "node:worker_threads";
import { loadPolicyFile } from "../core/policy/compiler";
import { auditEnvelope } from "../core/audit/batch";
import { contentHashForEnvelope } from "../core/canonical";
import type {
  AuditConfig,
  AuditResult,
  CallEnvelope,
  CallEnvelopeDraft,
} from "../core/types";

interface WorkerInput {
  workerId: number;
  calls: CallEnvelopeDraft[];
  policyPath: string;
  config: Pick<AuditConfig, "judgeMode" | "semanticSampleRate" | "riskThreshold" | "judgeTimeoutMs" | "engineVersion">;
}

interface LeanAudit {
  callId: string;
  findings: AuditResult["findings"];
  auditHash: string;
  engine: AuditResult["engine"];
  degraded: boolean;
  droppedUngrounded: number;
  policyHash: string;
  engineConfigHash: string;
  findingsHash: string;
  durationMs: number;
}

interface WorkerOutput {
  workerId: number;
  latencies: number[];
  audits: LeanAudit[];
  turns: number;
  findings: number;
  ungrounded: number;
  byRule: Record<string, number>;
}

const input = workerData as WorkerInput;
const policy = loadPolicyFile(input.policyPath);
const config: AuditConfig = {
  ...input.config,
  now: new Date(),
};

const latencies: number[] = [];
const audits: LeanAudit[] = [];
let turns = 0;
let findings = 0;
let ungrounded = 0;
const byRule: Record<string, number> = {};

async function run(): Promise<void> {
  for (const draft of input.calls) {
    const envelope: CallEnvelope = {
      ...draft,
      contentHash: contentHashForEnvelope(draft),
      receivedAt: new Date().toISOString(),
    };
    const start = performance.now();
    const audit = await auditEnvelope(envelope, policy, config);
    const elapsed = performance.now() - start;
    latencies.push(elapsed);
    turns += envelope.turns.length;
    findings += audit.findings.length;
    ungrounded += audit.droppedUngrounded;
    for (const finding of audit.findings) {
      byRule[finding.ruleCode] = (byRule[finding.ruleCode] ?? 0) + 1;
    }
    audits.push({
      callId: audit.callId,
      findings: audit.findings,
      auditHash: audit.auditHash,
      engine: audit.engine,
      degraded: audit.degraded,
      droppedUngrounded: audit.droppedUngrounded,
      policyHash: audit.policyHash,
      engineConfigHash: audit.engineConfigHash,
      findingsHash: audit.findingsHash,
      durationMs: audit.durationMs,
    });
  }
  const output: WorkerOutput = {
    workerId: input.workerId,
    latencies,
    audits,
    turns,
    findings,
    ungrounded,
    byRule,
  };
  parentPort?.postMessage(output);
}

run().catch((error) => {
  throw error;
});
