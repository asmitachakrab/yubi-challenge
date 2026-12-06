import { NextResponse } from "next/server";
import { runtime as pramaanRuntime } from "@/server/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { callId?: string; campaignId?: string } | null;
  const callId = body?.callId ?? `live-${Date.now()}`;
  pramaanRuntime().startLive(callId, body?.campaignId ?? "live-campaign");
  return NextResponse.json({ callId, campaignId: body?.campaignId ?? "live-campaign" });
}
