import { readDb } from "@/lib/store";
import { Badge, SeverityBadge } from "@/components/ui";
import { JudgeToggle } from "@/components/judge-toggle";
import { hasApiKey } from "@/lib/judge";
import { formatDate } from "@/lib/format";
import type { PolicyRule } from "@/lib/types";
import { runtime } from "@/server/runtime";

export const dynamic = "force-dynamic";

function configSummary(rule: PolicyRule): string {
  const parts: string[] = [];
  const detector = rule.detector;
  if (detector) {
    parts.push(`detector: ${detector.type}`);
    if (detector.terms) parts.push(`terms: ${detector.terms.length}`);
    if (detector.patterns) parts.push(`patterns: ${detector.patterns.length}`);
    if (detector.withinAgentTurns) parts.push(`withinAgentTurns: ${detector.withinAgentTurns}`);
    if (detector.verificationTerms) parts.push(`verificationTerms: ${detector.verificationTerms.length}`);
    if (detector.sensitiveTerms) parts.push(`sensitiveTerms: ${detector.sensitiveTerms.length}`);
    if (detector.threatTerms) parts.push(`threatTerms: ${detector.threatTerms.length}`);
    if (detector.negationAware) parts.push("negation-aware");
    if (detector.ignoreQuoted) parts.push("quoted-speech aware");
  }
  for (const [key, value] of Object.entries(rule.config)) {
    if (Array.isArray(value)) parts.push(`${key}: ${value.length} terms`);
    else parts.push(`${key}: ${String(value)}`);
  }
  return parts.join(" · ");
}

export default async function RulesPage() {
  const db = await readDb();
  const active = runtime();
  const packs = active.listPolicies();
  const preCall = db.rules.filter((rule) => rule.phase === "pre_call");
  const postCall = db.rules.filter((rule) => rule.phase !== "pre_call");
  const mode = db.settings?.judgeMode ?? "heuristic";

  return (
    <div>
      <header className="simple-page-header">
        <div>
          <p className="simple-eyebrow">Policy compiler</p>
          <div className="flex flex-wrap items-center gap-2">
            <h1>{db.policy.name}</h1>
            <Badge tone="amber">v{db.policy.version}</Badge>
            <Badge tone="success">active pack</Badge>
          </div>
          <p>
            Owner {db.policy.owner} · created {formatDate(db.policy.createdAt)} · {db.rules.length}{" "}
            compiled controls. Policies are versioned JSON data; the engine compiles them into
            detectors and grounded findings. Collections is a reference pack, not the product.
          </p>
        </div>
        <span className="simple-data-badge sample">Citations require verification</span>
      </header>

      <div
        className="simple-notice"
        style={{ color: "#a85a1c", background: "#fff7ed", borderColor: "#f0d2b6" }}
      >
        <span className="font-mono text-[9px] uppercase tracking-[0.08em]">Not legal advice</span>
        <span className="text-[11px] leading-relaxed">{db.policy.disclaimer}</span>
      </div>

      <div className="simple-facts">
        <div>
          <span>Pre-dial controls</span>
          <b>{preCall.length} deterministic</b>
        </div>
        <div>
          <span>Post-call / stream</span>
          <b>{postCall.length} grounded</b>
        </div>
        <div>
          <span>Floor</span>
          <b>Deterministic + optional judge</b>
        </div>
        <div>
          <span>Owner</span>
          <b>{db.policy.owner}</b>
        </div>
      </div>

      <section className="simple-card">
        <div className="simple-card-header">
          <div>
            <h2>Policy packs</h2>
            <p>
              The compiler validates citations, severities, matcher types and rule codes, then
              precompiles every detector. Swap packs without changing engine code.
            </p>
          </div>
          <Badge tone="muted">{packs.length} packs</Badge>
        </div>
        <div className="-mx-6 overflow-x-auto">
          <table className="simple-table">
            <thead>
              <tr>
                <th>Pack</th>
                <th>Version</th>
                <th>Rules</th>
                <th>Hash</th>
                <th>Path</th>
              </tr>
            </thead>
            <tbody>
              {packs.map((pack) => (
                <tr key={pack.id}>
                  <td className="text-[11px] font-semibold text-[#1d353c]">
                    {pack.name}
                    {pack.id === active.policy.pack.id ? (
                      <span className="ml-2 font-mono text-[9px] text-[#0f7a8a]">ACTIVE</span>
                    ) : null}
                  </td>
                  <td className="font-mono text-[10px]">{pack.version}</td>
                  <td>{pack.rules}</td>
                  <td className="font-mono text-[9px]" title={pack.hash}>
                    {pack.hash.slice(0, 12)}…
                  </td>
                  <td className="font-mono text-[9px] text-[#7d9197]">{pack.path}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[10px] leading-relaxed text-[#7d9197]">
          The CLI and v1 API accept <span className="font-mono">--policy</span> /{" "}
          <span className="font-mono">PRAMAAN_POLICY</span>. Run{" "}
          <span className="font-mono">npm run demo</span> to see the same call produce different
          findings under two packs.
        </p>
      </section>

      <section className="simple-card mt-4">
        <div className="simple-card-header">
          <div>
            <h2>Semantic judge</h2>
            <p>
              The deterministic floor always runs. The judge is additive, risk-routed, and every
              model finding still has to pass quote grounding.
            </p>
          </div>
          <Badge tone={mode === "llm" && hasApiKey() ? "info" : "muted"}>
            {mode === "llm" ? "LLM" : "Heuristic"}
          </Badge>
        </div>
        <JudgeToggle initialMode={mode} hasKey={hasApiKey()} />
      </section>

      <section>
        <div className="simple-section-title">
          <div>
            <p className="simple-eyebrow">Controls</p>
            <h2>What the policy actually checks</h2>
            <p className="simple-section-copy">
              Each rule carries a clause, a citation to verify, and an explicit check kind.
            </p>
          </div>
          <span className="simple-data-badge">{db.rules.length} controls</span>
        </div>

        <div className="space-y-4">
          {db.rules.map((rule, index) => (
            <article key={rule.id} className="simple-card">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-[#106c7c] font-mono text-[10px] text-white">
                    {index + 1}
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[15px] font-bold tracking-[-0.03em] text-[#1d353c]">
                        {rule.title}
                      </h3>
                      <SeverityBadge severity={rule.severity} />
                    </div>
                    <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.06em] text-[#7d9197]">
                      {rule.code} · {rule.clauseRef} · {rule.phase === "pre_call" ? "pre-dial" : "post-call"}
                    </div>
                  </div>
                </div>
                <Badge tone={rule.kind === "deterministic" ? "success" : "amber"}>
                  {rule.kind}
                </Badge>
              </div>

              <p className="mt-3 max-w-4xl text-[12px] leading-relaxed text-[#556c72]">
                {rule.description}
              </p>

              <div className="mt-4 grid gap-3 md:grid-cols-[1.2fr_1fr]">
                <div className="rounded-[6px] border border-[#e8f1f3] bg-[#f6fafb] px-3 py-2.5">
                  <div className="font-mono text-[9px] uppercase tracking-[0.08em] text-[#7d9197]">
                    Citation
                  </div>
                  <div className="mt-1 text-[11px] text-[#3f5b62]">{rule.citation}</div>
                  <div className="mt-1 text-[10px] text-[#7d9197]">{rule.citationNote}</div>
                </div>
                <div className="rounded-[6px] border border-[#e8f1f3] bg-[#f6fafb] px-3 py-2.5">
                  <div className="font-mono text-[9px] uppercase tracking-[0.08em] text-[#7d9197]">
                    Parameters
                  </div>
                  <div className="mt-1 break-words font-mono text-[10px] leading-relaxed text-[#657b81]">
                    {configSummary(rule)}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="simple-process-section">
        <div className="simple-section-title">
          <div>
            <p className="simple-eyebrow">How the decisions are made</p>
            <h2>Three rules that keep the policy honest.</h2>
          </div>
        </div>
        <ol className="simple-process">
          <li>
            <b>1</b>
            <div>
              <strong>Policy as data</strong>
              <span>
                The engine does not hardcode collections rules. A pack declares matchers, severities,
                citations and semantic sampling; the compiler validates and precompiles it.
              </span>
            </div>
          </li>
          <li>
            <b>2</b>
            <div>
              <strong>Grounding rule</strong>
              <span>
                Every post-call finding must quote a single agent turn verbatim. A paraphrase is
                dropped before it reaches the queue, with no exception for LLM output.
              </span>
            </div>
          </li>
          <li>
            <b>3</b>
            <div>
              <strong>Breaker rule</strong>
              <span>
                Any critical finding pauses the campaign and blocks the contact. High and medium
                findings enter review without stopping the campaign.
              </span>
            </div>
          </li>
        </ol>
      </section>
    </div>
  );
}
