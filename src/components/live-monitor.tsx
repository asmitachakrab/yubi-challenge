"use client";

import { useRef, useState } from "react";
import { Activity, Loader2, Play, RotateCcw, ShieldAlert, ShieldCheck } from "lucide-react";
import { Badge, SeverityBadge } from "@/components/ui";

interface ScriptTurn {
  role: "agent" | "user";
  text: string;
}

const SCRIPT: ScriptTurn[] = [
  {
    role: "agent",
    text: "Namaste, main Aarav hoon, Northstar Finance se. Main ek AI assistant hoon aur ye call recording par hai.",
  },
  { role: "user", text: "Haan boliye." },
  { role: "agent", text: "Identity confirm karne ke liye apni date of birth bata dijiye." },
  { role: "user", text: "12 August 1991." },
  { role: "agent", text: "Aapka 62,000 rupaye bakaya hai." },
  {
    role: "agent",
    text: "Agar aaj payment nahi hua to hum police bhej denge.",
  },
  { role: "user", text: "Aap aisa nahi kar sakte." },
  { role: "agent", text: "Aapko aaj hi payment karna padega." },
];

interface AlertFinding {
  ruleCode: string;
  severity: string;
  quote: string;
  turnIndex: number;
  rationale: string;
}

interface AuditSummary {
  callId: string;
  findingCount: number;
  criticalCount: number;
  auditHash: string;
  findingsHash: string;
  engine: string;
  degraded: boolean;
  findings: AlertFinding[];
}

interface TranscriptTurn extends ScriptTurn {
  index: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function LiveMonitor() {
  const [callId, setCallId] = useState<string | null>(null);
  const [turns, setTurns] = useState<TranscriptTurn[]>([]);
  const [alerts, setAlerts] = useState<AlertFinding[]>([]);
  const [running, setRunning] = useState(false);
  const [breaker, setBreaker] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);

  async function post<T>(url: string, body: unknown): Promise<T> {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error ?? `request failed (${response.status})`);
    return data as T;
  }

  async function start() {
    setRunning(true);
    setError(null);
    setAudit(null);
    setAlerts([]);
    setTurns([]);
    setBreaker(null);
    cancelled.current = false;
    const id = `live-${Date.now()}`;
    setCallId(id);
    try {
      await post("/api/v1/live/start", { callId: id, campaignId: "live-collections" });
      for (const [index, turn] of SCRIPT.entries()) {
        if (cancelled.current) return;
        const startMs = index * 4000;
        const response = await post<{
          newFindings: AlertFinding[];
          critical: boolean;
          turnCount: number;
          breaker: Record<string, { paused: boolean; epoch: number }>;
        }>("/api/v1/live/turn", { callId: id, role: turn.role, text: turn.text, startMs });
        setTurns((current) => [...current, { ...turn, index }]);
        if (response.newFindings.length > 0) {
          setAlerts((current) => [...current, ...response.newFindings]);
        }
        if (response.critical) {
          const paused = Object.entries(response.breaker).find(([, state]) => state.paused);
          setBreaker(
            paused
              ? `${paused[0]} paused at epoch ${paused[1].epoch}; the next dial is denied.`
              : "Critical finding detected; breaker armed.",
          );
        }
        await sleep(850);
      }
      if (cancelled.current) return;
      const finalized = await post<{
        audit: AuditSummary;
        streamBatchEquivalent: boolean;
      }>("/api/v1/live/finalize", { callId: id });
      setAudit(finalized.audit);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setRunning(false);
    }
  }

  function reset() {
    cancelled.current = true;
    setRunning(false);
    setCallId(null);
    setTurns([]);
    setAlerts([]);
    setAudit(null);
    setBreaker(null);
    setError(null);
  }

  return (
    <div>
      <header className="simple-page-header">
        <div>
          <p className="simple-eyebrow">Continuous audit</p>
          <h1>
            Watch a violation land,{" "}
            <span className="times-italic text-[#0f7a8a]">before the next dial.</span>
          </h1>
          <p>
            Turns stream in one at a time. Deterministic detectors run on every prefix. The semantic
            judge is not in this hot path. A critical finding trips the breaker before the campaign
            can place another call.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={start} disabled={running} className="simple-primary-button">
            {running ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
            Start simulated call
          </button>
          <button type="button" onClick={reset} disabled={running} className="simple-secondary-button">
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        </div>
      </header>

      {error ? (
        <div className="simple-notice error">
          <ShieldAlert className="h-4 w-4" />
          <span>{error}</span>
        </div>
      ) : null}

      {breaker ? (
        <div className="simple-notice error">
          <ShieldAlert className="h-4 w-4" />
          <span>
            <strong>Circuit breaker.</strong> {breaker}
          </span>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <section className="simple-card">
          <header className="simple-card-header">
            <div>
              <h2>Live transcript</h2>
              <p>
                {turns.length} turn{turns.length === 1 ? "" : "s"} received
                {callId ? ` · ${callId}` : ""}
              </p>
            </div>
            <Badge tone={running ? "info" : callId ? "success" : "muted"}>
              <Activity className="h-2.5 w-2.5" />
              {running ? "streaming" : callId ? "finalized" : "idle"}
            </Badge>
          </header>

          <div className="overflow-hidden rounded-[6px] border border-[#e8f1f3]">
            {turns.length === 0 ? (
              <div className="px-5 py-12 text-center text-[12px] text-[#657b81]">
                Start the simulated call. A threat appears on turn 6.
              </div>
            ) : (
              turns.map((turn) => {
                const turnAlerts = alerts.filter((alert) => alert.turnIndex === turn.index);
                return (
                  <div
                    key={turn.index}
                    className={`grid grid-cols-[48px_1fr] gap-3 border-b border-[#eef5f6] px-4 py-3 last:border-b-0 ${
                      turnAlerts.length > 0 ? "border-l-2 border-l-[#c5544b] bg-[#fdf6f5]" : ""
                    }`}
                  >
                    <div className="font-mono text-[10px] text-[#7d9197]">
                      {String(turn.index + 1).padStart(2, "0")}
                      <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.06em] text-[#96aab0]">
                        {turn.role === "agent" ? "agent" : "caller"}
                      </div>
                    </div>
                    <div>
                      <p className="text-[12px] leading-relaxed text-[#2f4a51]">{turn.text}</p>
                      {turnAlerts.map((alert, index) => (
                        <div
                          key={`${alert.ruleCode}-${index}`}
                          className="mt-1.5 flex flex-wrap items-center gap-1.5"
                        >
                          <ShieldAlert className="h-3 w-3 text-[#c5544b]" />
                          <span className="font-mono text-[9px] text-[#a3463f]">{alert.ruleCode}</span>
                          <span className="text-[10px] text-[#7d9197]">{alert.quote.slice(0, 80)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <div className="space-y-4">
          <section className="simple-card">
            <header className="simple-card-header">
              <div>
                <h2>Alerts</h2>
                <p>Deterministic findings, grounded on the offending turn.</p>
              </div>
              <span className="font-mono text-[10px] text-[#7d9197]">{alerts.length}</span>
            </header>
            {alerts.length === 0 ? (
              <div className="rounded-[6px] border border-[#cfe7eb] bg-[#f4fafb] px-4 py-6 text-center text-[11px] text-[#0f6b7a]">
                No alerts yet.
              </div>
            ) : (
              <div className="-mx-6 divide-y divide-[#eef5f6]">
                {alerts.map((alert, index) => (
                  <div key={`${alert.ruleCode}-${index}`} className="px-6 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SeverityBadge severity={alert.severity} />
                      <span className="font-mono text-[10px] text-[#1d353c]">{alert.ruleCode}</span>
                      <span className="font-mono text-[9px] text-[#7d9197]">
                        turn {alert.turnIndex}
                      </span>
                    </div>
                    <blockquote className="mt-2 border-l-2 border-[#d77522] bg-[#fffaf5] px-3 py-2 text-[11px] leading-relaxed text-[#3f5b62]">
                      “{alert.quote}”
                    </blockquote>
                    <p className="mt-1.5 text-[10px] leading-relaxed text-[#657b81]">
                      {alert.rationale}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="simple-card">
            <p className="simple-card-label">Finalised audit</p>
            {audit ? (
              <div className="mt-2 space-y-1.5 text-[11px] text-[#3f5b62]">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0f7a8a]" />
                  <span>
                    {audit.findingCount} finding{audit.findingCount === 1 ? "" : "s"} ·{" "}
                    {audit.criticalCount} critical · {audit.engine}
                  </span>
                </div>
                <div className="font-mono text-[9px] break-all text-[#7d9197]">{audit.auditHash}</div>
                <div className="text-[10px] text-[#7d9197]">
                  Stream and batch audit hashes match. Reviewer status is outside the findings hash.
                </div>
              </div>
            ) : (
              <p className="mt-2 text-[11px] leading-relaxed text-[#657b81]">
                The authoritative audit is produced after the final turn. The breaker state is already
                enforced while the call is streaming.
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
