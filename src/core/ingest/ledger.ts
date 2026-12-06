import type { AuditLedgerEntry, LedgerStatus } from "../types";

export class AuditLedger {
  private readonly entries = new Map<string, AuditLedgerEntry>();

  get(callId: string): AuditLedgerEntry | undefined {
    return this.entries.get(callId);
  }

  begin(
    callId: string,
    contentHash: string,
    policyHash: string,
    engineConfigHash: string,
    now: Date = new Date(),
  ): AuditLedgerEntry {
    const existing = this.entries.get(callId);
    if (existing) return existing;
    const entry: AuditLedgerEntry = {
      callId,
      contentHash,
      policyHash,
      engineConfigHash,
      status: "queued",
      attempts: 0,
      auditHash: null,
      firstSeenAt: now.toISOString(),
      lastAttemptAt: now.toISOString(),
      error: null,
    };
    this.entries.set(callId, entry);
    return entry;
  }

  complete(callId: string, auditHash: string, status: LedgerStatus = "audited"): void {
    const entry = this.entries.get(callId);
    if (!entry) throw new Error(`ledger has no entry for ${callId}`);
    entry.status = status;
    entry.auditHash = auditHash;
    entry.attempts += 1;
    entry.lastAttemptAt = new Date().toISOString();
    entry.error = null;
  }

  fail(callId: string, error: string): void {
    const entry = this.entries.get(callId);
    if (!entry) return;
    entry.status = "failed";
    entry.attempts += 1;
    entry.lastAttemptAt = new Date().toISOString();
    entry.error = error;
  }

  all(): AuditLedgerEntry[] {
    return Array.from(this.entries.values());
  }

  completedCount(): number {
    return this.all().filter((entry) => entry.status === "audited").length;
  }

  duplicateAuditCount(): number {
    return this.all().filter((entry) => entry.attempts > 1).length;
  }
}
