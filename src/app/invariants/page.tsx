import Link from "next/link";
import { ShieldCheck, ShieldAlert, TestTube2 } from "lucide-react";
import { INVARIANTS } from "@/core/invariants/catalog";
import { invariantSnapshot } from "@/server/invariant-snapshot";
import { Badge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function InvariantsPage() {
  const report = await invariantSnapshot();
  const byId = new Map(report.results.map((entry) => [entry.id, entry]));
  const failed = report.results.filter((entry) => !entry.ok).length;

  return (
    <div>
      <header className="simple-page-header">
        <div>
          <p className="simple-eyebrow">Invariant control room</p>
          <h1>
            Ten invariants,{" "}
            <span className="times-italic text-[#0f7a8a]">enforced at runtime.</span>
          </h1>
          <p>
            These are not slides. Every audit runs the monitor; a violation fails the run and the
            benchmark. The same checks are executable tests under{" "}
            <span className="font-mono text-[11px]">tests/invariants</span> and{" "}
            <span className="font-mono text-[11px]">tests/property</span>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={failed === 0 ? "success" : "danger"}>
            {failed === 0 ? (
              <>
                <ShieldCheck className="h-2.5 w-2.5" /> all invariants pass
              </>
            ) : (
              <>
                <ShieldAlert className="h-2.5 w-2.5" /> {failed} failing
              </>
            )}
          </Badge>
          <Badge tone="muted">policy {report.policyHash.slice(0, 10)}</Badge>
        </div>
      </header>

      <div className="simple-notice">
        <TestTube2 className="h-4 w-4" />
        <span>
          The monitor is fail-closed: an invariant failure marks the run failed, increments{" "}
          <span className="font-mono text-[10px]">pramaan_invariant_violations</span>, and blocks a
          clean benchmark claim. The generated sample is fixed-seed and reproducible.
        </span>
      </div>

      <section className="simple-facts">
        <div>
          <span>Invariants</span>
          <b>{report.results.length} / {INVARIANTS.length}</b>
        </div>
        <div>
          <span>Passing</span>
          <b>{report.results.filter((entry) => entry.ok).length}</b>
        </div>
        <div>
          <span>Failing</span>
          <b style={failed > 0 ? { color: "#a3463f" } : undefined}>{failed}</b>
        </div>
        <div>
          <span>Engine config</span>
          <b className="font-mono text-[10px]">{report.engineConfigHash.slice(0, 16)}</b>
        </div>
      </section>

      <section className="simple-process-section">
        <div className="simple-section-title">
          <div>
            <p className="simple-eyebrow">Executable specification</p>
            <h2>What the system promises, and where it is enforced.</h2>
            <p className="simple-section-copy">
              Each invariant has a runtime enforcement point, a failure mode, and a test family.
            </p>
          </div>
          <Link href="/scale" className="simple-data-badge">
            Scale proof →
          </Link>
        </div>

        <div className="simple-card overflow-hidden p-0">
          <table className="simple-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Invariant</th>
                <th>Status</th>
                <th>Measured / budget</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {INVARIANTS.map((definition) => {
                const entry = byId.get(definition.id);
                return (
                  <tr key={definition.id}>
                    <td className="font-mono text-[10px] text-[#0f6070]">{definition.id}</td>
                    <td>
                      <div className="text-[11px] font-semibold text-[#1d353c]">{definition.title}</div>
                      <div className="mt-0.5 max-w-xl text-[10px] leading-relaxed text-[#657b81]">
                        {definition.statement}
                      </div>
                      <div className="mt-1 font-mono text-[9px] text-[#96aab0]">
                        enforce: {definition.enforcement}
                      </div>
                    </td>
                    <td>
                      {entry ? (
                        <Badge tone={entry.ok ? "success" : "danger"}>
                          {entry.ok ? "PASS" : "FAIL"}
                        </Badge>
                      ) : (
                        <Badge tone="muted">NOT RUN</Badge>
                      )}
                    </td>
                    <td className="font-mono text-[10px] text-[#3f5b62]">
                      {entry?.measured !== null && entry?.measured !== undefined
                        ? String(entry.measured)
                        : "—"}
                      {entry?.budget !== null && entry?.budget !== undefined
                        ? ` / ${String(entry.budget)}`
                        : ""}
                    </td>
                    <td className="max-w-md text-[10px] leading-relaxed text-[#657b81]">
                      {entry?.detail ?? definition.test}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-[#d8e5e8] pt-5 text-[10px] text-[#7d9197]">
        <span>
          Report generated {new Date(report.generatedAt).toLocaleString("en-IN", {
            timeZone: "Asia/Kolkata",
          })}
        </span>
        <Link href="/live" className="text-[#0f6070] hover:underline">
          Watch a live call trip the breaker →
        </Link>
      </footer>
    </div>
  );
}
