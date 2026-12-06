import type { Metadata } from "next";
import "./globals.css";
import { Brand, NavLinks } from "@/components/nav";
import { Badge } from "@/components/ui";
import { hasApiKey } from "@/lib/judge";
import { getCompiledPolicy } from "@/lib/policy";
import { readDb } from "@/lib/store";

export const metadata: Metadata = {
  title: "Pramaan Yubi — voice-agent safety invariants",
  description:
    "Provider-agnostic, continuous audit for AI voice agents: a deterministic floor, a risk-tiered semantic judge, and tamper-evident evidence.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const db = await readDb();
  const policy = getCompiledPolicy();
  const mode = db.settings?.judgeMode ?? "heuristic";
  const engine = mode === "llm" ? (hasApiKey() ? "LLM judge" : "LLM (no key)") : "Deterministic";

  return (
    <html lang="en">
      <body>
        <div className="app-shell">
          <header className="topbar no-print">
            <div className="topbar-brand">
              <Brand />
            </div>
            <nav className="topbar-nav" aria-label="Main navigation">
              <NavLinks />
            </nav>
            <div className="topbar-status">
              <span className="status-dot" />
              <span className="hidden font-mono text-[9px] uppercase tracking-[0.08em] text-[#7d9197] lg:inline">
                Chain verified
              </span>
              <Badge tone="success">Deterministic floor</Badge>
              <Badge tone="muted">Policy v{policy.pack.version}</Badge>
              <Badge tone={mode === "llm" && hasApiKey() ? "info" : "muted"}>{engine}</Badge>
            </div>
          </header>

          <main className="workspace">{children}</main>
        </div>
      </body>
    </html>
  );
}
