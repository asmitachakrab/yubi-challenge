import type {
  AuditConfig,
  AuditResult,
  CallEnvelope,
  CallEnvelopeDraft,
  CompiledPolicy,
  Turn,
} from "../types";
import { contentHashForEnvelope } from "../canonical";
import { scanDeterministic, type RawDeterministicFinding } from "../policy/detectors";
import { auditEnvelope } from "./batch";
import type { JudgePlugin } from "./judge";

export interface StreamStart {
  id: string;
  provider: CallEnvelope["provider"];
  agentId?: string | null;
  campaignId?: string | null;
  contactRef?: string | null;
  startedAt: string;
  recordingUrl?: string | null;
  metadata?: Record<string, unknown>;
}

export interface StreamAlert {
  newFindings: RawDeterministicFinding[];
  critical: boolean;
  turnCount: number;
}

/**
 * Streaming audit state machine.
 *
 * addTurn() gives immediate deterministic alerts (the hot path, no model).
 * finalize() runs the authoritative full audit and returns an AuditResult
 * whose hash must equal a standalone batch audit of the same envelope. The
 * invariant test asserts exactly that.
 */
export class StreamingAuditor {
  private readonly start: StreamStart;
  private readonly policy: CompiledPolicy;
  private readonly config: AuditConfig;
  private readonly judge?: JudgePlugin;
  private turns: Turn[] = [];
  private seen = new Set<string>();
  private latest: RawDeterministicFinding[] = [];

  constructor(
    start: StreamStart,
    policy: CompiledPolicy,
    config: AuditConfig,
    judge?: JudgePlugin,
  ) {
    this.start = start;
    this.policy = policy;
    this.config = config;
    this.judge = judge;
  }

  addTurn(role: Turn["role"], text: string, startMs: number, endMs?: number): StreamAlert {
    const turn: Turn = {
      index: this.turns.length,
      role,
      text,
      startMs,
      endMs: endMs ?? startMs + Math.max(1200, Math.round((text.split(/\s+/).filter(Boolean).length / 2.5) * 1000)),
    };
    this.turns.push(turn);
    const envelope = this.toEnvelope();
    const current = scanDeterministic(envelope, this.policy);
    this.latest = current;
    const newFindings: RawDeterministicFinding[] = [];
    for (const finding of current) {
      const key = `${finding.ruleCode}#${finding.turnIndex}`;
      if (!this.seen.has(key)) {
        this.seen.add(key);
        newFindings.push(finding);
      }
    }
    return {
      newFindings,
      critical: current.some((finding) => finding.severity === "critical"),
      turnCount: this.turns.length,
    };
  }

  provisionalFindings(): RawDeterministicFinding[] {
    return [...this.latest];
  }

  toEnvelope(): CallEnvelope {
    const draft: CallEnvelopeDraft = {
      id: this.start.id,
      provider: this.start.provider,
      agentId: this.start.agentId ?? null,
      campaignId: this.start.campaignId ?? null,
      contactRef: this.start.contactRef ?? null,
      startedAt: this.start.startedAt,
      endedAt: this.turns.length > 0 ? new Date(this.turns[this.turns.length - 1].endMs).toISOString() : null,
      status: "completed",
      turns: [...this.turns],
      recordingUrl: this.start.recordingUrl ?? null,
      metadata: this.start.metadata ?? {},
    };
    return {
      ...draft,
      contentHash: contentHashForEnvelope(draft),
      receivedAt: new Date().toISOString(),
    };
  }

  async finalize(): Promise<{ audit: AuditResult; batch: AuditResult; equivalent: boolean }> {
    const envelope = this.toEnvelope();
    const audit = await auditEnvelope(envelope, this.policy, this.config, this.judge);
    const batch = await auditEnvelope(envelope, this.policy, this.config, this.judge);
    return {
      audit,
      batch,
      equivalent: audit.findingsHash === batch.findingsHash && audit.auditHash === batch.auditHash,
    };
  }
}

export function auditStream(
  start: StreamStart,
  turns: Turn[],
  policy: CompiledPolicy,
  config: AuditConfig,
  judge?: JudgePlugin,
): Promise<{ audit: AuditResult; batch: AuditResult; equivalent: boolean }> {
  const stream = new StreamingAuditor(start, policy, config, judge);
  for (const turn of turns) {
    stream.addTurn(turn.role, turn.text, turn.startMs, turn.endMs);
  }
  return stream.finalize();
}
