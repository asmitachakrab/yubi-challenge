import type { CallEnvelopeDraft, Provider, Turn, TurnRole } from "../core/types";
import { hashJson, hashPhone, maskPhone } from "../core/canonical";

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function str(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

export function roleOf(value: unknown): TurnRole {
  const role = String(value ?? "").toLowerCase();
  if (["assistant", "agent", "bot", "ai", "model"].includes(role)) return "agent";
  if (["user", "customer", "human", "caller", "client"].includes(role)) return "user";
  return "system";
}

export function toMs(value: number | null): number | null {
  if (value === null) return null;
  // Timestamps below 1000 are almost always seconds; above are milliseconds.
  return value > 1000 ? Math.round(value) : Math.round(value * 1000);
}

export function approxDuration(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1200, Math.round((words / 2.5) * 1000));
}

export function parseTurnArray(items: unknown[]): Turn[] {
  const parsed = items
    .map((item) => {
      const record = asRecord(item);
      if (!record) return null;
      const text = str(record.text) ?? str(record.content) ?? str(record.message) ?? str(record.transcript);
      if (!text) return null;
      return {
        role: roleOf(record.role ?? record.speaker ?? record.type),
        text,
        start: toMs(num(record.startMs ?? record.start_ms ?? record.start_time ?? record.start ?? record.timestamp)),
        end: toMs(num(record.endMs ?? record.end_ms ?? record.end_time ?? record.end)),
      };
    })
    .filter(Boolean) as { role: TurnRole; text: string; start: number | null; end: number | null }[];

  let cursor = 0;
  return parsed.map((item, index) => {
    const start = item.start ?? cursor;
    const end = item.end ?? start + approxDuration(item.text);
    cursor = end;
    return { index, role: item.role, text: item.text, startMs: start, endMs: end };
  });
}

export function parseTranscriptString(input: string): Turn[] {
  const lines = input
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  let cursor = 0;
  return lines.map((line, index) => {
    const match = line.match(/^(assistant|agent|bot|ai|user|customer|human|caller)\s*:\s*(.+)$/i);
    const role = match ? roleOf(match[1]) : "agent";
    const text = match ? match[2] : line;
    const duration = approxDuration(text);
    const turn = { index, role, text, startMs: cursor, endMs: cursor + duration };
    cursor += duration;
    return turn;
  });
}

export function statusOf(value: unknown): CallEnvelopeDraft["status"] {
  const status = String(value ?? "completed").toLowerCase();
  if (status.includes("no-answer") || status.includes("no_answer") || status.includes("missed")) {
    return "no_answer";
  }
  if (["completed", "ended", "call-disconnected", "done", "finished"].includes(status)) {
    return "completed";
  }
  if (["queued", "ringing", "in-progress", "in_progress", "initiated"].includes(status)) {
    return "in_progress";
  }
  return "error";
}

export function contactRefFrom(payload: Record<string, unknown>): string | null {
  const explicit = str(payload.contact_ref) ?? str(payload.contactRef);
  if (explicit) return explicit;
  const phone = str(payload.phone) ?? str(payload.to_number) ?? str(payload.customer_number);
  if (!phone) return null;
  return `sha256:${hashPhone(phone)} mask:${maskPhone(phone)}`;
}

export function normalizeGeneric(
  payload: unknown,
  provider: Provider = "generic",
): CallEnvelopeDraft {
  const root = asRecord(payload) ?? {};
  const data = asRecord(root.data) ?? root;
  const transcript = data.transcript ?? data.turns ?? data.messages ?? root.transcript;
  let turns: Turn[] = [];
  if (Array.isArray(transcript)) turns = parseTurnArray(transcript);
  else if (typeof transcript === "string") turns = parseTranscriptString(transcript);

  const durationSec = num(data.duration ?? data.conversation_duration ?? data.duration_seconds);
  const lastEnd = turns.length > 0 ? turns[turns.length - 1].endMs : 0;
  const durationMs = durationSec !== null ? Math.round(durationSec * 1000) : lastEnd;
  const startedAt =
    str(data.started_at) ??
    str(data.startedAt) ??
    str(data.created_at) ??
    str(data.createdAt) ??
    new Date().toISOString();
  const endedAt =
    str(data.ended_at) ??
    str(data.endedAt) ??
    (lastEnd > 0 ? new Date(new Date(startedAt).getTime() + lastEnd).toISOString() : null);

  const id =
    str(data.call_id) ??
    str(data.callId) ??
    str(data.id) ??
    str(data.execution_id) ??
    `call-${hashJson(payload).slice(0, 16)}`;

  const metadata: Record<string, unknown> = {};
  for (const key of ["agent_id", "campaign_id", "campaign", "user_data", "metadata", "cost", "cost_inr"]) {
    if (data[key] !== undefined) metadata[key] = data[key];
  }

  return {
    id,
    provider,
    agentId: str(data.agent_id) ?? str(data.agentId) ?? null,
    campaignId: str(data.campaign_id) ?? str(data.campaignId) ?? null,
    contactRef: contactRefFrom(data) ?? contactRefFrom(root),
    startedAt,
    endedAt,
    status: statusOf(data.status ?? root.status),
    turns,
    recordingUrl:
      str(data.recording_url) ??
      str(data.recordingUrl) ??
      str(asRecord(data.telephony_data)?.recording_url) ??
      null,
    metadata: { ...metadata, durationMs },
  };
}
