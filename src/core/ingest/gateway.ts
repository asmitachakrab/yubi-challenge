import type {
  AuditConfig,
  AuditResult,
  CallEnvelope,
  CallEnvelopeDraft,
  CompiledPolicy,
  IngestReceipt,
} from "../types";
import { contentHashForEnvelope } from "../canonical";
import { auditEnvelope } from "../audit/batch";
import type { JudgePlugin } from "../audit/judge";
import { BoundedQueue } from "../queue/bounded";
import { AuditLedger } from "./ledger";

export interface IngestGatewayOptions {
  policy: CompiledPolicy;
  config: AuditConfig;
  judge?: JudgePlugin;
  queue: BoundedQueue<CallEnvelope>;
  ledger?: AuditLedger;
  onAudit?: (audit: AuditResult, envelope: CallEnvelope) => void | Promise<void>;
}

export class IngestGateway {
  private readonly policy: CompiledPolicy;
  private readonly config: AuditConfig;
  private readonly judge?: JudgePlugin;
  private readonly queue: BoundedQueue<CallEnvelope>;
  readonly ledger: AuditLedger;
  private readonly onAudit?: IngestGatewayOptions["onAudit"];

  constructor(options: IngestGatewayOptions) {
    this.policy = options.policy;
    this.config = options.config;
    this.judge = options.judge;
    this.queue = options.queue;
    this.ledger = options.ledger ?? new AuditLedger();
    this.onAudit = options.onAudit;
  }

  get policyHash(): string {
    return this.policy.packHash;
  }

  queueStats() {
    return this.queue.stats();
  }

  async ingest(draft: CallEnvelopeDraft): Promise<IngestReceipt> {
    const contentHash = contentHashForEnvelope(draft);
    const envelope: CallEnvelope = {
      ...draft,
      contentHash,
      receivedAt: new Date().toISOString(),
    };

    const existing = this.ledger.get(envelope.id);
    if (existing) {
      if (
        existing.contentHash === contentHash &&
        existing.policyHash === this.policy.packHash
      ) {
        return {
          accepted: false,
          duplicate: true,
          conflict: false,
          backpressured: false,
          callId: envelope.id,
          contentHash,
          auditHash: existing.auditHash,
          reason: "execution id and content hash already audited",
        };
      }
      return {
        accepted: false,
        duplicate: false,
        conflict: true,
        backpressured: false,
        callId: envelope.id,
        contentHash,
        auditHash: null,
        reason: "execution id reused with different content; quarantined as conflict",
      };
    }

    this.ledger.begin(envelope.id, contentHash, this.policy.packHash, "", this.config.now);
    const queued = await this.queue.enqueue(envelope);
    if (!queued.accepted) {
      this.ledger.fail(envelope.id, queued.reason);
      return {
        accepted: false,
        duplicate: false,
        conflict: false,
        backpressured: true,
        callId: envelope.id,
        contentHash,
        auditHash: null,
        reason: queued.reason,
      };
    }

    return {
      accepted: true,
      duplicate: false,
      conflict: false,
      backpressured: false,
      callId: envelope.id,
      contentHash,
      auditHash: null,
      reason: "accepted and queued for audit",
    };
  }

  async processNext(): Promise<AuditResult | null> {
    const envelope = this.queue.dequeue();
    if (!envelope) return null;
    return this.process(envelope);
  }

  async process(envelope: CallEnvelope): Promise<AuditResult> {
    try {
      const audit = await auditEnvelope(envelope, this.policy, this.config, this.judge);
      this.ledger.complete(
        envelope.id,
        audit.auditHash,
        audit.degraded ? "degraded" : "audited",
      );
      await this.onAudit?.(audit, envelope);
      return audit;
    } catch (error) {
      this.ledger.fail(envelope.id, (error as Error).message);
      throw error;
    }
  }

  async drain(): Promise<AuditResult[]> {
    const results: AuditResult[] = [];
    for (;;) {
      const audit = await this.processNext();
      if (!audit) return results;
      results.push(audit);
    }
  }
}
