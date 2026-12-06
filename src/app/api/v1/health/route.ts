import { NextResponse } from "next/server";
import { runtime as pramaanRuntime } from "@/server/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const active = pramaanRuntime();
  const queue = active.queueStats();
  const audits = Array.from(active.audits.values());
  const latest = active.scale() as { p99Ms?: number } | null;
  const invariants = active.invariants();
  const violations = invariants?.results.filter((entry) => !entry.ok).length ?? 0;
  return NextResponse.json({
    ok: violations === 0 && queue.dropped === 0,
    mode: process.env.PRAMAAN_MODE ?? "demo",
    policy: {
      id: active.policy.pack.id,
      version: active.policy.pack.version,
      hash: active.policy.packHash,
      path: active.policyPath,
    },
    counts: {
      calls: active.calls.size,
      audits: active.audits.size,
      findings: audits.reduce((sum, audit) => sum + audit.findings.length, 0),
      degraded: audits.filter((audit) => audit.degraded).length,
      liveSessions: active.live.size,
    },
    queue,
    degraded: audits.filter((audit) => audit.degraded).length,
    invariantViolations: violations,
    p99Ms: latest?.p99Ms ?? null,
    breaker: active.dial.snapshot(),
  });
}
