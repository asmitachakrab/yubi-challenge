import { NextResponse } from "next/server";
import { runtime as pramaanRuntime } from "@/server/runtime";
import { auditSummary } from "@/server/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const active = pramaanRuntime();
  const audit = active.audits.get(id);
  if (!audit) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({
    call: active.calls.get(id) ?? null,
    audit: auditSummary(audit),
  });
}
