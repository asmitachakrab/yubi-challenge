import { auditEnvelope, defaultAuditConfig } from "@/core/audit/batch";
import { contentHashForEnvelope } from "@/core/canonical";
import { evaluateRuntimeInvariants } from "@/core/invariants/engine";
import type { AuditResult, CallEnvelope, InvariantReport } from "@/core/types";
import { generateCalls } from "@/cli/generate";
import { runtime } from "./runtime";

/**
 * A live snapshot for the Invariant Control Room when the committed benchmark
 * artifact is absent. It uses a fixed seed so the result is reproducible.
 */
export async function invariantSnapshot(): Promise<InvariantReport> {
  const active = runtime();
  const existing = active.invariants();
  if (existing) return existing;

  const drafts = generateCalls({ calls: 120, seed: 11 });
  const config = { ...defaultAuditConfig(new Date()), judgeMode: "null" as const, semanticSampleRate: 0 };
  const calls: CallEnvelope[] = drafts.map((draft) => ({
    ...draft,
    contentHash: contentHashForEnvelope(draft),
    receivedAt: new Date().toISOString(),
  }));
  const audits: AuditResult[] = [];
  const latencies: number[] = [];
  for (const call of calls) {
    const start = performance.now();
    const audit = await auditEnvelope(call, active.policy, config);
    latencies.push(performance.now() - start);
    audits.push(audit);
  }
  latencies.sort((a, b) => a - b);
  const p99 = latencies[Math.min(latencies.length - 1, Math.ceil(0.99 * latencies.length) - 1)] ?? 0;
  return evaluateRuntimeInvariants({
    calls,
    audits,
    policy: active.policy,
    config,
    p99Ms: p99,
    duplicateIngest: 0,
  });
}
