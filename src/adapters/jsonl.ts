import type { CallEnvelopeDraft, Provider } from "../core/types";
import { normalizeGeneric } from "./generic";

export function parseJsonlEnvelopes(text: string, provider: Provider = "jsonl"): CallEnvelopeDraft[] {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => normalizeGeneric(JSON.parse(line), provider));
}

export function toJsonl(values: unknown[]): string {
  return values.map((value) => JSON.stringify(value)).join("\n") + (values.length > 0 ? "\n" : "");
}
