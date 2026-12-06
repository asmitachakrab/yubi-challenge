import { NextResponse } from "next/server";
import { runtime as pramaanRuntime } from "@/server/runtime";
import { auditSummary } from "@/server/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { callId?: string } | null;
  if (!body?.callId) return NextResponse.json({ error: "callId_required" }, { status: 400 });
  const active = pramaanRuntime();
  const result = await active.finalizeLive(body.callId);
  if (!result) return NextResponse.json({ error: "not_found" }, { status: 404 });
  active.audits.set(result.audit.callId, result.audit);
  return NextResponse.json({
    audit: auditSummary(result.audit),
    streamBatchEquivalent: result.equivalent,
    auditHash: result.audit.auditHash,
  });
}
