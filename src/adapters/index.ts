import type { CallEnvelopeDraft, Provider } from "../core/types";
import { normalizeBolna } from "./bolna";
import { normalizeGeneric } from "./generic";
import { normalizeRetell } from "./retell";
import { normalizeVapi } from "./vapi";

export function normalizeProvider(payload: unknown, provider: Provider = "generic"): CallEnvelopeDraft {
  switch (provider) {
    case "bolna":
      return normalizeBolna(payload);
    case "vapi":
      return normalizeVapi(payload);
    case "retell":
      return normalizeRetell(payload);
    case "jsonl":
    case "generic":
    case "seed":
    case "live":
    default:
      return normalizeGeneric(payload, provider);
  }
}

export { normalizeBolna, normalizeGeneric, normalizeRetell, normalizeVapi };
