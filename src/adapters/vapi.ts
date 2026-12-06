import type { CallEnvelopeDraft } from "../core/types";
import { asRecord, normalizeGeneric } from "./generic";

/**
 * Vapi commonly nests the transcript under artifact.transcript and the call
 * metadata under call. This adapter normalises the common shape; unknown
 * fields are ignored rather than throwing.
 */
export function normalizeVapi(payload: unknown): CallEnvelopeDraft {
  const root = asRecord(payload) ?? {};
  const call = asRecord(root.call) ?? root;
  const artifact = asRecord(root.artifact) ?? asRecord(call.artifact) ?? {};
  const customer = asRecord(call.customer) ?? asRecord(root.customer) ?? {};
  const transcript = artifact.transcript ?? root.transcript ?? call.transcript;
  return normalizeGeneric(
    {
      ...call,
      transcript,
      id: call.id ?? root.id ?? root.callId,
      status: call.status ?? root.status,
      started_at: call.startedAt ?? call.createdAt ?? root.createdAt,
      ended_at: call.endedAt,
      recording_url: call.recordingUrl ?? artifact.recordingUrl,
      agent_id: call.assistantId ?? root.assistantId,
      campaign_id: call.campaignId ?? root.campaignId,
      phone: customer.number,
    },
    "vapi",
  );
}
