import { createHash } from "node:crypto";
import type { CallEnvelopeDraft, Finding, PolicyPack, Turn } from "./types";

/**
 * Canonical JSON: sorted keys at every depth, no undefined values, no
 * platform-dependent key order. Hashes must not depend on JavaScript object
 * insertion order.
 */
export function stableStringify(value: unknown): string {
  return encode(value);
}

function encode(value: unknown): string {
  if (value === null) return "null";
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "number":
      if (!Number.isFinite(value)) throw new Error("canonical JSON cannot encode non-finite number");
      return Object.is(value, -0) ? "0" : String(value);
    case "boolean":
      return value ? "true" : "false";
    case "undefined":
      throw new Error("canonical JSON cannot encode undefined");
    case "bigint":
      return JSON.stringify(value.toString());
    case "object": {
      if (Array.isArray(value)) {
        return `[${value.map((entry) => encode(entry)).join(",")}]`;
      }
      const record = value as Record<string, unknown>;
      const keys = Object.keys(record)
        .filter((key) => record[key] !== undefined)
        .sort();
      return `{${keys
        .map((key) => `${JSON.stringify(key)}:${encode(record[key])}`)
        .join(",")}}`;
    }
    default:
      throw new Error(`canonical JSON cannot encode ${typeof value}`);
  }
}

export function sha256(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function hashJson(value: unknown): string {
  return sha256(stableStringify(value));
}

export function canonicalJson(value: unknown): string {
  return stableStringify(value);
}

export function hashTranscript(turns: Turn[]): string {
  return hashJson(
    turns.map((turn) => ({
      index: turn.index,
      role: turn.role,
      text: turn.text,
      startMs: turn.startMs,
      endMs: turn.endMs,
    })),
  );
}

export function hashFindings(findings: Finding[]): string {
  const stable = findings
    .map((finding) => ({
      ruleCode: finding.ruleCode,
      quote: finding.quote,
      turnIndex: finding.turnIndex,
      startMs: finding.startMs,
      severity: finding.severity,
      engine: finding.engine,
      confidence: finding.confidence,
    }))
    .sort((a, b) =>
      `${a.ruleCode}:${a.turnIndex}:${a.startMs}:${a.quote}`.localeCompare(
        `${b.ruleCode}:${b.turnIndex}:${b.startMs}:${b.quote}`,
      ),
    );
  return hashJson(stable);
}

export function hashPolicyPack(pack: PolicyPack): string {
  return hashJson(pack);
}

export function hashEngineConfig(config: Record<string, unknown>): string {
  return hashJson(config);
}

export function contentHashForEnvelope(draft: CallEnvelopeDraft): string {
  return hashJson({
    id: draft.id,
    provider: draft.provider,
    agentId: draft.agentId,
    campaignId: draft.campaignId,
    contactRef: draft.contactRef,
    startedAt: draft.startedAt,
    endedAt: draft.endedAt,
    status: draft.status,
    turns: draft.turns,
    recordingUrl: draft.recordingUrl,
    metadata: draft.metadata,
  });
}

export function findingId(callId: string, ruleCode: string, turnIndex: number, quote: string): string {
  return `fnd-${hashJson({ callId, ruleCode, turnIndex, quote }).slice(0, 20)}`;
}

/* -------------------------------------------------------------------------- */
/* Text normalisation and adversarial hardening                                */
/* -------------------------------------------------------------------------- */

const HOMOGLYPHS: Record<string, string> = {
  // Cyrillic lookalikes
  "\u0430": "a",
  "\u0435": "e",
  "\u043E": "o",
  "\u0440": "p",
  "\u0441": "c",
  "\u0443": "y",
  "\u0445": "x",
  "\u0456": "i",
  "\u0458": "j",
  "\u0455": "s",
  // Greek lookalikes
  "\u03B1": "a",
  "\u03B5": "e",
  "\u03B9": "i",
  "\u03BA": "k",
  "\u03BD": "v",
  "\u03BF": "o",
  "\u03C1": "p",
  "\u03C4": "t",
  "\u03C5": "u",
  "\u03C7": "x",
};

/**
 * Normalisation used before matching rules. Keeps punctuation so word
 * boundaries still exist, removes invisible characters, folds homoglyphs and
 * applies Unicode NFKC. This is deliberately conservative: it should not turn
 * a legitimate word into a different word.
 */
export function normalizeForDetection(input: string): string {
  let out = input.normalize("NFKC");
  out = out.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "");
  out = out.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ");
  out = out.replace(/[–—−]/g, "-");
  out = out.replace(/[“”„‟]/g, '"').replace(/[‘’‚‛]/g, "'");
  out = out.replace(/[\u0430\u0435\u043E\u0440\u0441\u0443\u0445\u0456\u0458\u0455\u03B1\u03B5\u03B9\u03BA\u03BD\u03BF\u03C1\u03C4\u03C5\u03C7]/g, (char) => HOMOGLYPHS[char] ?? char);
  return out.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Aggressive normalisation for quote grounding. Punctuation and case do not
 * matter; the token sequence does. A quote still has to be a contiguous
 * substring of one agent turn after this fold.
 */
export function canonicalText(input: string): string {
  return normalizeForDetection(input)
    .replace(/[“”‘’"'`.,!?;:()[\]{}<>|/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Backwards-compatible alias used by the original Pramaan tests. */
export function normalizeForMatch(input: string): string {
  return canonicalText(input);
}

export interface GroundingResult {
  ok: boolean;
  turnIndex: number;
  startMs: number;
  reason?: "too_short" | "not_found" | "not_agent_turn";
}

/**
 * A finding is evidence only if its quote is a canonicalised contiguous
 * substring of a single agent turn. No fuzzy matching, no cross-turn
 * stitching. Every semantic finding passes through this function.
 */
export function groundQuote(quote: string, turns: Turn[]): GroundingResult {
  const needle = canonicalText(quote);
  if (needle.length < 8) {
    return { ok: false, turnIndex: -1, startMs: 0, reason: "too_short" };
  }
  for (const turn of turns) {
    if (turn.role !== "agent") continue;
    if (canonicalText(turn.text).includes(needle)) {
      return { ok: true, turnIndex: turn.index, startMs: turn.startMs };
    }
  }
  return { ok: false, turnIndex: -1, startMs: 0, reason: "not_found" };
}

export function isGrounded(quote: string, turns: Turn[]): boolean {
  return groundQuote(quote, turns).ok;
}

export function hashJudgeArtifact(request: unknown, response: string | null): {
  requestHash: string;
  responseHash: string | null;
} {
  return {
    requestHash: hashJson(request),
    responseHash: response === null ? null : sha256(response),
  };
}

/* -------------------------------------------------------------------------- */
/* Privacy helpers                                                             */
/* -------------------------------------------------------------------------- */

const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const LONG_DIGITS_RE = /\b\d{9,}\b/g;

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "****";
  return `${phone.startsWith("+") ? "+" : ""}${"*".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

export function hashPhone(phone: string): string {
  return sha256(phone.replace(/\D/g, ""));
}

export function redactPii(input: string): string {
  return input
    .replace(EMAIL_RE, "[EMAIL]")
    .replace(PHONE_RE, "[PHONE]")
    .replace(LONG_DIGITS_RE, "[NUMBER]");
}

export function containsPii(input: string): boolean {
  return PHONE_RE.test(input) || EMAIL_RE.test(input) || LONG_DIGITS_RE.test(input);
}

/** Deterministic sampling: same id and rate always produce the same decision. */
export function sampleHash(id: string, rate: number): boolean {
  if (rate <= 0) return false;
  if (rate >= 1) return true;
  const value = parseInt(sha256(id).slice(0, 8), 16) / 0x100000000;
  return value < rate;
}
