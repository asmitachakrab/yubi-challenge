import { NextResponse } from "next/server";
import { normalizeProvider } from "@/adapters";
import type { Provider } from "@/core/types";
import { runtime as pramaanRuntime } from "@/server/runtime";
import { auditSummary } from "@/server/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const active = pramaanRuntime();
  return NextResponse.json({
    calls: Array.from(active.calls.values()).map((call) => ({
      id: call.id,
      provider: call.provider,
      campaignId: call.campaignId,
      agentId: call.agentId,
      status: call.status,
      turns: call.turns.length,
      startedAt: call.startedAt,
      contentHash: call.contentHash,
    })),
    audits: Array.from(active.audits.values()).map(auditSummary),
  });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as unknown;
  if (!body) return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  const list = Array.isArray(body)
    ? body
    : Array.isArray((body as { calls?: unknown[] }).calls)
      ? (body as { calls: unknown[] }).calls
      : [body];
  const provider = (request.headers.get("x-pramaan-provider") ?? "generic") as Provider;
  const drafts = list.map((entry) => normalizeProvider(entry, provider));
  const result = await pramaanRuntime().ingestBatch(drafts);
  return NextResponse.json(
    {
      receipts: result.receipts,
      audits: result.audits.map(auditSummary),
    },
    { status: 202 },
  );
}
