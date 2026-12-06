import { runtime as pramaanRuntime } from "@/server/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const active = pramaanRuntime();
  const queue = active.queueStats();
  const audits = Array.from(active.audits.values());
  const findings = audits.reduce((sum, audit) => sum + audit.findings.length, 0);
  const degraded = audits.filter((audit) => audit.degraded).length;
  const latest = active.scale() as { p99Ms?: number } | null;
  const invariants = active.invariants();
  const violations = invariants?.results.filter((entry) => !entry.ok).length ?? 0;
  const breakers = active.dial.snapshot();
  const paused = Object.values(breakers).filter((entry) => entry.paused).length;

  const lines = [
    "# HELP pramaan_calls_total Calls seen by the v1 ingest gateway.",
    "# TYPE pramaan_calls_total gauge",
    `pramaan_calls_total ${active.calls.size}`,
    "# HELP pramaan_audits_total Completed audits.",
    "# TYPE pramaan_audits_total gauge",
    `pramaan_audits_total ${active.audits.size}`,
    "# HELP pramaan_findings_total Findings emitted.",
    "# TYPE pramaan_findings_total gauge",
    `pramaan_findings_total ${findings}`,
    "# HELP pramaan_degraded_total Calls whose semantic judge degraded.",
    "# TYPE pramaan_degraded_total gauge",
    `pramaan_degraded_total ${degraded}`,
    "# HELP pramaan_queue_depth Current queue depth.",
    "# TYPE pramaan_queue_depth gauge",
    `pramaan_queue_depth ${queue.depth}`,
    "# HELP pramaan_queue_capacity Queue capacity.",
    "# TYPE pramaan_queue_capacity gauge",
    `pramaan_queue_capacity ${queue.capacity}`,
    "# HELP pramaan_queue_spooled_total Items durably spooled on overflow.",
    "# TYPE pramaan_queue_spooled_total counter",
    `pramaan_queue_spooled_total ${queue.spooled}`,
    "# HELP pramaan_queue_dropped_total Items silently dropped (must stay 0).",
    "# TYPE pramaan_queue_dropped_total counter",
    `pramaan_queue_dropped_total ${queue.dropped}`,
    "# HELP pramaan_invariant_violations Invariants failing in the latest run.",
    "# TYPE pramaan_invariant_violations gauge",
    `pramaan_invariant_violations ${violations}`,
    "# HELP pramaan_p99_latency_ms Latest deterministic p99 per call.",
    "# TYPE pramaan_p99_latency_ms gauge",
    `pramaan_p99_latency_ms ${latest?.p99Ms ?? 0}`,
    "# HELP pramaan_breaker_paused Campaigns/agents paused by the breaker.",
    "# TYPE pramaan_breaker_paused gauge",
    `pramaan_breaker_paused ${paused}`,
  ];
  return new Response(`${lines.join("\n")}\n`, {
    headers: { "Content-Type": "text/plain; version=0.0.4; charset=utf-8" },
  });
}
