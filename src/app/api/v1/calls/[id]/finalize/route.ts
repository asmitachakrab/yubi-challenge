import { NextResponse } from "next/server";
import { runtime as pramaanRuntime } from "@/server/runtime";
import { auditSummary } from "@/server/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const active = pramaanRuntime();
  const result = await active.finalizeLive(id);
  if (!result) return NextResponse.json({ error: "not_found" }, { status: 404 });
  active.audits.set(result.audit.callId, result.audit);
  return NextResponse.json({
    audit: auditSummary(result.audit),
    streamBatchEquivalent: result.equivalent,
    auditHash: result.audit.auditHash,
  });
}
