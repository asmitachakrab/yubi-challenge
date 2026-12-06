import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyReport } from "@/core/evidence/chain";
import type { Report } from "@/core/types";
import { runtime as pramaanRuntime } from "@/server/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ report: z.unknown() });

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const active = pramaanRuntime();
  const report = parsed.data.report as Report;
  const verification = verifyReport(
    report,
    Array.from(active.calls.values()),
    Array.from(active.audits.values()),
  );
  return NextResponse.json({ verification });
}
