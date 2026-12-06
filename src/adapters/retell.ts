import type { CallEnvelopeDraft } from "../core/types";
import { asRecord, normalizeGeneric } from "./generic";

/**
 * Retell returns transcript objects and call metadata at the top level in
 * most webhook shapes. This adapter keeps the core free of Retell-specific
 * types.
 */
export function normalizeRetell(payload: unknown): CallEnvelopeDraft {
  const root = asRecord(payload) ?? {};
  const call = asRecord(root.call) ?? root;
  return normalizeGeneric(
    {
      ...call,
      transcript: call.transcript ?? root.transcript,
      id: call.call_id ?? call.id ?? root.call_id,
      status: call.call_status ?? call.status ?? root.status,
      started_at: call.start_timestamp ?? call.started_at,
      ended_at: call.end_timestamp ?? call.ended_at,
      recording_url: call.recording_url ?? root.recording_url,
      agent_id: call.agent_id ?? root.agent_id,
      campaign_id: call.campaign_id ?? root.campaign_id,
      phone: call.to_number ?? root.to_number,
    },
    "retell",
  );
}
