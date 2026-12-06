import { NextResponse } from "next/server";
import { normalizeProvider } from "@/adapters";
import type { Provider } from "@/core/types";
import { runtime as pramaanRuntime } from "@/server/runtime";
import { auditSummary } from "@/server/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROVIDERS = new Set<Provider>(["bolna", "vapi", "retell", "generic", "jsonl", "live"]);

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const header = request.headers.get("x-pramaan-provider") ?? "";
  const bodyProvider = typeof body.provider === "string" ? body.provider : "";
  const provider = (bodyProvider || header || "generic") as Provider;
  if (!PROVIDERS.has(provider)) {
    return NextResponse.json({ error: "unsupported_provider", provider }, { status: 400 });
  }
  const payload = body.payload ?? body;
  const draft = normalizeProvider(payload, provider);
  const result = await pramaanRuntime().ingest(draft);
  const status = result.receipt.accepted
    ? 202
    : result.receipt.conflict
      ? 409
      : result.receipt.backpressured
        ? 429
        : 200;
  return NextResponse.json(
    {
      provider,
      receipt: result.receipt,
      audit: result.audit ? auditSummary(result.audit) : null,
    },
    { status },
  );
}
