import type { AuditResult } from "@/core/types";

export function auditSummary(audit: AuditResult) {
  return {
    callId: audit.callId,
    findings: audit.findings,
    findingCount: audit.findings.length,
    criticalCount: audit.findings.filter((finding) => finding.severity === "critical").length,
    engine: audit.engine,
    degraded: audit.degraded,
    risk: audit.risk,
    judged: audit.judged,
    judgeStatus: audit.judgeStatus,
    auditHash: audit.auditHash,
    policyHash: audit.policyHash,
    engineConfigHash: audit.engineConfigHash,
    findingsHash: audit.findingsHash,
    droppedUngrounded: audit.droppedUngrounded,
    durationMs: audit.durationMs,
  };
}
