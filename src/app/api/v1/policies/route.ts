import { NextResponse } from "next/server";
import { runtime as pramaanRuntime } from "@/server/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const active = pramaanRuntime();
  return NextResponse.json({
    active: {
      id: active.policy.pack.id,
      name: active.policy.pack.name,
      version: active.policy.pack.version,
      hash: active.policy.packHash,
      compiler: active.policy.compilerVersion,
      path: active.policyPath,
    },
    packs: active.listPolicies(),
  });
}
