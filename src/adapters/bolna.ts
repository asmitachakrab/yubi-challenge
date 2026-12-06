import type { CallEnvelopeDraft } from "../core/types";
import { asRecord, normalizeGeneric, parseTurnArray, parseTranscriptString, statusOf, str } from "./generic";

/**
 * Bolna payloads vary by plan and endpoint. This adapter is tolerant: it
 * accepts array or string transcripts, nested data, telephony_data, and
 * user_data as an object or JSON string. It returns only the canonical
 * envelope; no Bolna type leaks into the core.
 */
export function normalizeBolna(payload: unknown): CallEnvelopeDraft {
  const root = asRecord(payload) ?? {};
  const data = asRecord(root.data) ?? root;
  const telephony = asRecord(data.telephony_data) ?? asRecord(root.telephony_data) ?? {};
  const rawUserData = data.user_data ?? root.user_data;
  const userData =
    typeof rawUserData === "string"
      ? (() => {
          try {
            return JSON.parse(rawUserData) as Record<string, unknown>;
          } catch {
            return null;
          }
        })()
      : asRecord(rawUserData);

  const transcript = data.transcript ?? root.transcript;
  let turns = Array.isArray(transcript)
    ? parseTurnArray(transcript)
    : typeof transcript === "string"
      ? parseTranscriptString(transcript)
      : [];
  if (turns.length === 0 && Array.isArray(data.transcript_object)) {
    turns = parseTurnArray(data.transcript_object);
  }

  const normalized = normalizeGeneric(
    {
      ...data,
      transcript: turns,
      call_id: str(data.id) ?? str(data.execution_id) ?? str(root.id) ?? str(root.execution_id),
      status: statusOf(data.status ?? root.status),
      campaign_id: str(userData?.campaign_id) ?? str(data.campaign_id),
      agent_id: str(data.agent_id) ?? str(root.agent_id),
      recording_url: str(data.recording_url) ?? str(root.recording_url) ?? str(telephony.recording_url),
      started_at:
        str(data.created_at) ?? str(data.initiated_at) ?? str(root.created_at) ?? new Date().toISOString(),
      phone: str(telephony.to_number) ?? str(data.recipient_phone_number) ?? str(root.recipient_phone_number),
    },
    "bolna",
  );

  return {
    ...normalized,
    metadata: {
      ...normalized.metadata,
      campaignId: str(userData?.campaign_id) ?? null,
      contactId: str(userData?.contact_id) ?? null,
      bolnaDuration: data.conversation_duration ?? null,
    },
  };
}
