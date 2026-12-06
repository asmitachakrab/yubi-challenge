import { NextResponse } from "next/server";
import { INVARIANTS } from "@/core/invariants/catalog";
import { invariantSnapshot } from "@/server/invariant-snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const latest = await invariantSnapshot();
  return NextResponse.json({ catalog: INVARIANTS, latest });
}
