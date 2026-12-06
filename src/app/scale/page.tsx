import Link from "next/link";
import { Activity, ArrowUpRight, Cpu, FlaskConical, Gauge } from "lucide-react";
import type { BenchmarkResult } from "@/core/types";
import { runtime } from "@/server/runtime";
import { Badge } from "@/components/ui";

export const dynamic = "force-dynamic";

interface RedteamSummary {
  policyId: string;
  policyHash: string;
  families: Record<
    string,
    { cases: number; detected: number; missedCodes: number; falsePositiveCases: number }
  >;
  totals: { cases: number; detected: number; missedCodes: number; falsePositiveCases: number };
}

function ms(value: number | undefined): string {
  if (value === undefined || value === null) return "—";
  if (value < 1) return `${(value * 1000).toFixed(0)} µs`;
  if (value < 1000) return `${value.toFixed(2)} ms`;
  return `${(value / 1000).toFixed(2)} s`;
}

export default async function ScalePage() {
  const active = runtime();
  const latest = active.scale() as BenchmarkResult | null;
  const redteam = active.redteam() as RedteamSummary | null;

  return (
    <div>
      <header className="simple-page-header">
        <div>
          <p className="simple-eyebrow">Scale proof</p>
          <h1>
            100,000 calls a day is a{" "}
            <span className="times-italic text-[#0f7a8a]">routing problem.</span>
          </h1>
          <p>
            100k/day is 1.16 calls/sec on average, 3.5/sec across eight business hours, and about
            14/sec at 4× peak. The deterministic floor runs on every call. The optional semantic
            judge is risk-routed, so the expensive path never defines the throughput ceiling.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="success">
            <Gauge className="h-2.5 w-2.5" /> deterministic floor
          </Badge>
          <Badge tone="muted">{latest?.workers ?? 1} worker(s)</Badge>
        </div>
      </header>

      {!latest ? (
        <div className="simple-notice">
          <Activity className="h-4 w-4" />
          <span>
            No benchmark artifact yet. Run{" "}
            <span className="font-mono text-[10px]">npm run bench -- --calls 100000</span> or{" "}
            <span className="font-mono text-[10px]">npm run demo</span> to generate{" "}
            <span className="font-mono text-[10px]">benchmarks/results/latest.json</span>.
          </span>
        </div>
      ) : (
        <>
          <section className="simple-summary-grid" aria-label="Benchmark summary">
            <article className="simple-summary-main">
              <span>Deterministic calls benchmarked</span>
              <strong>{latest.calls.toLocaleString()}</strong>
              <p>
                {latest.callsPerSec.toFixed(1)} calls/sec · {latest.turnsPerSec.toFixed(0)} turns/sec ·{" "}
                {ms(latest.wallMs)} wall time on {latest.workers} worker(s).
              </p>
              <div className="simple-progress">
                <span>
                  <b>{latest.invariantViolations}</b> invariant failures ·{" "}
                  <b>{latest.ungrounded}</b> ungrounded findings
                </span>
                <i>
                  <em style={{ width: latest.invariantViolations === 0 ? "100%" : "35%" }} />
                </i>
              </div>
            </article>
            <article className="simple-stat">
              <span>p99 latency</span>
              <strong>{ms(latest.p99Ms)}</strong>
              <p>
                p50 {ms(latest.p50Ms)} · p95 {ms(latest.p95Ms)} · p99.9 {ms(latest.p999Ms)}.
              </p>
            </article>
            <article className="simple-stat">
              <span>Findings emitted</span>
              <strong>{latest.deterministicFindings.toLocaleString()}</strong>
              <p>
                Heap {latest.heapUsedMb} MB. The judge is off in this run, so the floor is measured
                without a model in the hot path.
              </p>
            </article>
          </section>

          <section className="simple-process-section">
            <div className="simple-section-title">
              <div>
                <p className="simple-eyebrow">Environment and assumptions</p>
                <h2>What this number actually measures.</h2>
              </div>
              <Badge tone="muted">{latest.policyId}</Badge>
            </div>
            <div className="simple-card overflow-hidden p-0">
              <table className="simple-table">
                <thead>
                  <tr>
                    <th>Parameter</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(latest.environment).map(([key, value]) => (
                    <tr key={key}>
                      <td className="font-mono text-[10px] text-[#657b81]">{key}</td>
                      <td className="text-[11px] text-[#3f5b62]">{String(value)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td className="font-mono text-[10px] text-[#657b81]">policyHash</td>
                    <td className="font-mono text-[10px] break-all text-[#3f5b62]">
                      {latest.policyHash}
                    </td>
                  </tr>
                  <tr>
                    <td className="font-mono text-[10px] text-[#657b81]">semantic sample</td>
                    <td className="text-[11px] text-[#3f5b62]">
                      2% risk-routed sample in the collections pack; 100% deterministic floor
                    </td>
                  </tr>
                  <tr>
                    <td className="font-mono text-[10px] text-[#657b81]">baseline data</td>
                    <td className="text-[11px] text-[#3f5b62]">
                      Fixed-seed synthetic corpus, 8–20 turns per call, mixed compliant, violating,
                      and adversarial families
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {latest.families ? (
            <section className="simple-process-section">
              <div className="simple-section-title">
                <div>
                  <p className="simple-eyebrow">Generalisation</p>
                  <h2>Detection by family, including honest misses.</h2>
                  <p className="simple-section-copy">
                    The deterministic floor is high-precision, not omniscient. The semantic layer is
                    where paraphrases and implied threats are expected to be caught.
                  </p>
                </div>
                <Badge tone="warning">deterministic-only</Badge>
              </div>
              <div className="simple-card overflow-hidden p-0">
                <table className="simple-table">
                  <thead>
                    <tr>
                      <th>Family</th>
                      <th>Calls</th>
                      <th>Expected labels</th>
                      <th>Detected calls</th>
                      <th>False-positive calls</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(latest.families).map(([family, stats]) => (
                      <tr key={family}>
                        <td className="font-mono text-[10px] text-[#3f5b62]">{family}</td>
                        <td>{stats.calls}</td>
                        <td>{stats.expected}</td>
                        <td className="text-[#0f6b7a]">{stats.detected}</td>
                        <td className="text-[#a3463f]">{stats.falsePositiveCalls}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {latest.findingsByRule ? (
            <section className="simple-process-section">
              <div className="simple-section-title">
                <div>
                  <p className="simple-eyebrow">Rule volume</p>
                  <h2>Which controls fired at scale.</h2>
                </div>
              </div>
              <div className="simple-card overflow-hidden p-0">
                <table className="simple-table">
                  <thead>
                    <tr>
                      <th>Rule</th>
                      <th>Findings</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(latest.findingsByRule)
                      .sort((a, b) => b[1] - a[1])
                      .map(([rule, count]) => (
                        <tr key={rule}>
                          <td className="font-mono text-[10px] text-[#3f5b62]">{rule}</td>
                          <td>{count.toLocaleString()}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </>
      )}

      {redteam ? (
        <section className="simple-process-section">
          <div className="simple-section-title">
            <div>
              <p className="simple-eyebrow">Adversarial suite</p>
              <h2>Red-team results, with the misses left visible.</h2>
              <p className="simple-section-copy">
                {redteam.totals.detected}/{redteam.totals.cases} cases detected;{" "}
                {redteam.totals.missedCodes} missed codes;{" "}
                {redteam.totals.falsePositiveCases} false-positive cases under{" "}
                {redteam.policyId}.
              </p>
            </div>
            <Link href="/invariants" className="simple-data-badge">
              Invariants →
            </Link>
          </div>
          <div className="simple-card overflow-hidden p-0">
            <table className="simple-table">
              <thead>
                <tr>
                  <th>Family</th>
                  <th>Cases</th>
                  <th>Detected</th>
                  <th>Missed codes</th>
                  <th>False-positive cases</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(redteam.families).map(([family, stats]) => (
                  <tr key={family}>
                    <td className="font-mono text-[10px] text-[#3f5b62]">{family}</td>
                    <td>{stats.cases}</td>
                    <td className="text-[#0f6b7a]">{stats.detected}</td>
                    <td className="text-[#ae611b]">{stats.missedCodes}</td>
                    <td className="text-[#a3463f]">{stats.falsePositiveCases}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-[#d8e5e8] pt-5 text-[10px] text-[#7d9197]">
        <span className="inline-flex items-center gap-2">
          <Cpu className="h-3.5 w-3.5 text-[#0f7a8a]" />
          The real bottleneck is 100% LLM auditing, not deterministic auditing.
        </span>
        <Link href="/live" className="inline-flex items-center gap-1 text-[#0f6070] hover:underline">
          <FlaskConical className="h-3 w-3" /> Watch the stream <ArrowUpRight className="h-3 w-3" />
        </Link>
      </footer>
    </div>
  );
}
