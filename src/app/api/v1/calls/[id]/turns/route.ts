import { NextResponse } from "next/server";
import { z } from "zod";
import { runtime as pramaanRuntime } from "@/server/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  role: z.enum(["agent", "user"]),
  text: z.string(),
  startMs: z.number().nonnegative().optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_request", issues: parsed.error.issues }, { status: 400 });
  }
  const active = pramaanRuntime();
  active.startLive(id);
  const alert = active.addLiveTurn(
    id,
    parsed.data.role,
    parsed.data.text,
    parsed.data.startMs ?? 0,
  );
  return NextResponse.json({
    callId: id,
    turnCount: alert.turnCount,
    critical: alert.critical,
    newFindings: alert.newFindings,
    breaker: active.dial.snapshot(),
  });
}
