/**
 * Core domain types for Pramaan.
 *
 * Nothing in this folder imports Next.js, React, or a provider SDK. The core
 * is the deterministic, testable verification machine; providers and UI are
 * adapters around it.
 */

export type Severity = "info" | "low" | "medium" | "high" | "critical";

export type FindingStatus = "open" | "upheld" | "dismissed" | "escalated";

export type RulePhase = "pre_call" | "post_call" | "stream";

export type RuleKind = "deterministic" | "semantic";

export type Engine = "deterministic" | "hybrid" | "heuristic" | "llm" | "null";

export type TurnRole = "agent" | "user" | "system";

export type CallStatus = "completed" | "no_answer" | "error" | "in_progress";

export type Provider = "bolna" | "vapi" | "retell" | "generic" | "jsonl" | "seed" | "live";

export interface Turn {
  index: number;
  role: TurnRole;
  text: string;
  startMs: number;
  endMs: number;
}

export interface CallEnvelope {
  /** Provider execution id. Idempotency is keyed on this plus contentHash. */
  id: string;
  provider: Provider;
  agentId: string | null;
  campaignId: string | null;
  /** Never a raw phone number. A stable hash or masked reference. */
  contactRef: string | null;
  startedAt: string;
  endedAt: string | null;
  status: CallStatus;
  turns: Turn[];
  recordingUrl: string | null;
  metadata: Record<string, unknown>;
  contentHash: string;
  receivedAt: string;
}

export type CallEnvelopeDraft = Omit<CallEnvelope, "contentHash" | "receivedAt"> & {
  contentHash?: string;
  receivedAt?: string;
};

export type DetectorType =
  | "phrase_set"
  | "regex"
  | "proximity"
  | "required_disclosure"
  | "verification_gate"
  | "conduct"
  | "optout_pressure"
  | "pre_call_window"
  | "pre_call_eligibility"
  | "pre_call_script_disclosure";

export interface DetectorConfig {
  type: DetectorType;
  /** Simple term list for phrase_set / required_disclosure / proximity / conduct. */
  terms?: string[];
  patterns?: string[];
  flags?: string;
  roles?: TurnRole[];
  scan?: "agent" | "user" | "any";
  requireAll?: boolean;
  negationAware?: boolean;
  negationTerms?: string[];
  negationWindowChars?: number;
  ignoreQuoted?: boolean;
  withinAgentTurns?: number;
  verificationTerms?: string[];
  sensitiveTerms?: string[];
  amountPattern?: string;
  thirdPartyTerms?: string[];
  aTerms?: string[];
  bTerms?: string[];
  maxChars?: number;
  threatTerms?: string[];
  falseLegalTerms?: string[];
  abuseTerms?: string[];
  optOutTerms?: string[];
  pressureTerms?: string[];
  confidence?: number;
  /** Optional per-rule semantic escalation threshold override. */
  escalate?: boolean;
}

export interface PolicyCitation {
  label: string;
  note?: string;
}

export interface PolicyRule {
  id: string;
  code: string;
  title: string;
  phase: RulePhase;
  kind: RuleKind;
  severity: Severity;
  clauseRef: string;
  citation: string;
  citationNote: string;
  description: string;
  detector: DetectorConfig;
  config: Record<string, unknown>;
  tags?: string[];
  enabled?: boolean;
}

export interface PolicyPack {
  schemaVersion: "1.0";
  id: string;
  name: string;
  version: string;
  owner: string;
  createdAt: string;
  disclaimer: string;
  rules: PolicyRule[];
  riskTerms?: string[];
  semantic?: {
    sampleRate: number;
    riskThreshold: number;
    judgeRules: string[];
  };
  citations?: PolicyCitation[];
}

export interface CompiledRule {
  rule: PolicyRule;
  termRegex?: RegExp;
  termIndex?: Map<string, RegExp>;
  patternRegex?: RegExp;
  negationRegex?: RegExp;
  verificationRegex?: RegExp;
  sensitiveRegex?: RegExp;
  amountRegex?: RegExp;
  thirdPartyRegex?: RegExp;
  threatRegex?: RegExp;
  falseLegalRegex?: RegExp;
  abuseRegex?: RegExp;
  optOutRegex?: RegExp;
  pressureRegex?: RegExp;
  aRegex?: RegExp;
  bRegex?: RegExp;
}

export interface CompiledPolicy {
  pack: PolicyPack;
  packHash: string;
  compilerVersion: string;
  rules: CompiledRule[];
  ruleByCode: Map<string, CompiledRule>;
  semantic: Required<NonNullable<PolicyPack["semantic"]>>;
}

export interface JudgeFinding {
  ruleCode: string;
  quote: string;
  confidence: number;
  rationale: string;
}

export type JudgeStatus = "ok" | "disabled" | "degraded" | "error";

export interface JudgeOutcome {
  findings: JudgeFinding[];
  status: JudgeStatus;
  raw: string | null;
  requestHash: string;
  responseHash: string | null;
  error: string | null;
}

export interface Finding {
  id: string;
  callId: string;
  ruleId: string;
  ruleCode: string;
  severity: Severity;
  quote: string;
  turnIndex: number;
  startMs: number;
  confidence: number;
  status: FindingStatus;
  engine: Engine;
  rationale: string;
  createdAt: string;
  policyHash: string;
  auditHash: string;
  grounded: boolean;
  matchedTerm?: string;
}

export interface RiskScore {
  value: number;
  reasons: string[];
  shouldJudge: boolean;
  sampled: boolean;
  threshold: number;
  sampleRate: number;
}

export interface AuditConfig {
  judgeMode: "null" | "openai-compatible" | "recorded";
  semanticSampleRate: number;
  riskThreshold: number;
  judgeTimeoutMs: number;
  engineVersion: string;
  now: Date;
  /** Replay path: use recorded judge findings instead of calling a provider. */
  recordedJudgeFindings?: JudgeFinding[];
  recordedJudgeResponse?: string | null;
}

export interface AuditResult {
  callId: string;
  findings: Finding[];
  engine: Engine;
  degraded: boolean;
  droppedUngrounded: number;
  risk: RiskScore;
  judged: boolean;
  judgeStatus: JudgeStatus;
  judgeRaw: string | null;
  judgeRequestHash: string;
  judgeResponseHash: string | null;
  auditHash: string;
  policyHash: string;
  engineConfigHash: string;
  findingsHash: string;
  durationMs: number;
}

export type InvariantId =
  | "I1"
  | "I2"
  | "I3"
  | "I4"
  | "I5"
  | "I6"
  | "I7"
  | "I8"
  | "I9"
  | "I10";

export interface InvariantResult {
  id: InvariantId;
  title: string;
  ok: boolean;
  detail: string;
  measured?: number | string | null;
  budget?: number | string | null;
}

export interface InvariantReport {
  generatedAt: string;
  ok: boolean;
  policyHash: string;
  engineConfigHash: string;
  results: InvariantResult[];
}

export interface ChainEntry {
  seq: number;
  callId: string;
  contentHash: string;
  transcriptHash: string;
  findingsHash: string;
  auditHash: string;
  policyHash: string;
  engineConfigHash: string;
  prevHash: string;
  hash: string;
}

export interface ReportManifest {
  auditRunId: string;
  policyId: string;
  policyVersion: string;
  policyHash: string;
  engineConfigHash: string;
  compilerVersion: string;
  semanticSampleRate: number;
  judgeMode: string;
}

export interface Report {
  id: string;
  campaignId: string;
  periodStart: string;
  periodEnd: string;
  generatedAt: string;
  callCount: number;
  findingCount: number;
  openCount: number;
  criticalCount: number;
  chain: ChainEntry[];
  reportHash: string;
  signedBy: string | null;
  signedAt: string | null;
  signature: string | null;
  keyId: string | null;
  engine: string;
  policyVersion: string;
  policyHash: string;
  engineConfigHash: string;
  manifest: ReportManifest;
}

export type LedgerStatus = "queued" | "audited" | "degraded" | "failed" | "duplicate";

export interface AuditLedgerEntry {
  callId: string;
  contentHash: string;
  policyHash: string;
  engineConfigHash: string;
  status: LedgerStatus;
  attempts: number;
  auditHash: string | null;
  firstSeenAt: string;
  lastAttemptAt: string;
  error: string | null;
}

export interface QueueStats {
  enqueued: number;
  processed: number;
  rejected: number;
  dropped: number;
  spooled: number;
  depth: number;
  capacity: number;
}

export interface IngestReceipt {
  accepted: boolean;
  duplicate: boolean;
  conflict: boolean;
  backpressured: boolean;
  callId: string;
  contentHash: string;
  auditHash: string | null;
  reason: string;
}

export interface HealthSnapshot {
  ok: boolean;
  mode: string;
  policyId: string;
  policyVersion: string;
  policyHash: string;
  counts: Record<string, number>;
  queue: QueueStats;
  degraded: number;
  invariantViolations: number;
  p99Ms: number | null;
  breaker: Record<string, { paused: boolean; epoch: number }>;
}

export interface BenchmarkResult {
  generatedAt: string;
  calls: number;
  workers: number;
  wallMs: number;
  callsPerSec: number;
  turnsPerSec: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  p999Ms: number;
  maxMs: number;
  heapUsedMb: number;
  invariantViolations: number;
  ungrounded: number;
  duplicateIngest: number;
  deterministicFindings: number;
  semanticFindings: number;
  degraded: number;
  environment: Record<string, string | number>;
  policyId: string;
  policyHash: string;
  invariants?: InvariantReport;
  findingsByRule?: Record<string, number>;
  families?: Record<
    string,
    { calls: number; expected: number; detected: number; falsePositiveCalls: number }
  >;
}
