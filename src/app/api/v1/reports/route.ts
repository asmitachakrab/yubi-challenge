import { NextResponse } from "next/server";
import { z } from "zod";
import { defaultAuditConfig, engineConfigHash } from "@/core/audit/batch";
import { buildReport, signReport, verifyReport } from "@/core/evidence/chain";
import { runtime as pramaanRuntime } from "@/server/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  campaignId: z.string().optional(),
  signedBy: z.string().min(2).max(120).optional(),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_request", issues: parsed.error.issues }, { status: 400 });
  }
  const active = pramaanRuntime();
  const calls = Array.from(active.calls.values());
  if (calls.length === 0) {
    return NextResponse.json(
      {
        error: "no_calls",
        message: "Ingest at least one call through /api/v1/ingest before building a report.",
      },
      { status: 404 },
    );
  }
  const campaignId = parsed.data.campaignId ?? calls[0].campaignId ?? "default";
  const audits = Array.from(active.audits.values());
  const config = defaultAuditConfig(new Date());
  const unsigned = buildReport({
    campaignId,
    calls,
    audits,
    policy: active.policy,
    engineConfigHash: engineConfigHash(active.policy, config),
    now: new Date(),
  });
  const report = parsed.data.signedBy
    ? signReport(unsigned, parsed.data.signedBy, new Date())
    : unsigned;
  const verification = verifyReport(report, calls, audits);
  return NextResponse.json({ report, verification });
}
