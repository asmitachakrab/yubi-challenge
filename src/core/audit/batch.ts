import type {
  AuditConfig,
  AuditResult,
  CallEnvelope,
  CompiledPolicy,
  Engine,
  Finding,
  JudgeFinding,
  JudgeOutcome,
  JudgeStatus,
} from "../types";
import {
  findingId,
  groundQuote,
  hashEngineConfig,
  hashFindings,
  hashJson,
  sha256,
} from "../canonical";
import { scanDeterministic, type RawDeterministicFinding } from "../policy/detectors";
import { scoreRisk } from "./risk";
import type { JudgePlugin } from "./judge";

export const ENGINE_VERSION = "pramaan-core/1.0.0";

export function defaultAuditConfig(now: Date = new Date()): AuditConfig {
  return {
    judgeMode:
      (process.env.PRAMAAN_JUDGE ?? "null").toLowerCase() === "openai-compatible"
        ? "openai-compatible"
        : "null",
    semanticSampleRate: Number(process.env.PRAMAAN_SEMANTIC_SAMPLE_RATE ?? 0.02),
    riskThreshold: Number(process.env.PRAMAAN_RISK_THRESHOLD ?? 0.55),
    judgeTimeoutMs: Number(process.env.PRAMAAN_JUDGE_TIMEOUT_MS ?? 20_000),
    engineVersion: ENGINE_VERSION,
    now,
  };
}

export function engineConfigHash(
  policy: CompiledPolicy,
  config: AuditConfig,
): string {
  return hashEngineConfig({
    engineVersion: config.engineVersion,
    compilerVersion: policy.compilerVersion,
    policyHash: policy.packHash,
    judgeMode: config.judgeMode,
    semanticSampleRate: config.semanticSampleRate,
    riskThreshold: config.riskThreshold,
    judgeTimeoutMs: config.judgeTimeoutMs,
  });
}

interface Candidate {
  ruleCode: string;
  quote: string;
  confidence: number;
  rationale: string;
  engine: Engine;
  matchedTerm?: string;
}

function candidateFromDeterministic(finding: RawDeterministicFinding): Candidate {
  return {
    ruleCode: finding.ruleCode,
    quote: finding.quote,
    confidence: finding.confidence,
    rationale: finding.rationale,
    engine: "deterministic",
    matchedTerm: finding.matchedTerm,
  };
}

function candidatesFromJudge(findings: JudgeFinding[]): Candidate[] {
  return findings.map((finding) => ({
    ruleCode: finding.ruleCode,
    quote: finding.quote,
    confidence: finding.confidence,
    rationale: finding.rationale,
    engine: "hybrid",
  }));
}

async function runJudge(
  envelope: CallEnvelope,
  policy: CompiledPolicy,
  config: AuditConfig,
  judge: JudgePlugin | undefined,
): Promise<{ outcome: JudgeOutcome | null; judged: boolean; status: JudgeStatus }> {
  if (policy.semantic.judgeRules.length === 0) {
    return { outcome: null, judged: false, status: "disabled" };
  }

  if (config.judgeMode === "recorded") {
    const findings = config.recordedJudgeFindings ?? [];
    const raw = config.recordedJudgeResponse ?? null;
    return {
      outcome: {
        findings,
        status: "ok",
        raw,
        requestHash: hashJson({ recorded: true, callId: envelope.id }),
        responseHash: raw === null ? null : sha256(raw),
        error: null,
      },
      judged: true,
      status: "ok",
    };
  }

  if (!judge) {
    return { outcome: null, judged: false, status: "disabled" };
  }

  const outcome = await judge.judge(envelope, policy, config.judgeTimeoutMs);
  const judged = outcome.status !== "disabled";
  return { outcome, judged, status: outcome.status };
}

/**
 * Audit one call. The deterministic floor always runs on 100% of calls. The
 * semantic judge is additive, risk-routed, and optional. Every finding is
 * grounded before it can enter the result.
 */
export async function auditEnvelope(
  envelope: CallEnvelope,
  policy: CompiledPolicy,
  config: AuditConfig = defaultAuditConfig(),
  judge?: JudgePlugin,
): Promise<AuditResult> {
  const started = Date.now();
  const deterministic = scanDeterministic(envelope, policy);
  const risk = scoreRisk(
    envelope,
    policy,
    deterministic,
    config.riskThreshold,
    config.semanticSampleRate,
  );

  const { outcome, judged, status } = risk.shouldJudge
    ? await runJudge(envelope, policy, config, judge)
    : { outcome: null as JudgeOutcome | null, judged: false, status: "disabled" as JudgeStatus };

  const allowedJudgeRules = new Set(policy.semantic.judgeRules);
  const judgeFindings = (outcome?.findings ?? []).filter((finding) =>
    allowedJudgeRules.has(finding.ruleCode.trim().toUpperCase()),
  );

  const candidates: Candidate[] = [
    ...deterministic.map(candidateFromDeterministic),
    ...candidatesFromJudge(judgeFindings),
  ];

  const byOccurrence = new Map<string, Finding>();
  let droppedUngrounded = 0;

  for (const candidate of candidates) {
    const code = candidate.ruleCode.trim().toUpperCase();
    const rule = policy.ruleByCode.get(code);
    if (!rule) {
      droppedUngrounded += 1;
      continue;
    }
    const grounded = groundQuote(candidate.quote, envelope.turns);
    if (!grounded.ok) {
      droppedUngrounded += 1;
      continue;
    }
    const finding: Finding = {
      id: findingId(envelope.id, rule.rule.code, grounded.turnIndex, candidate.quote),
      callId: envelope.id,
      ruleId: rule.rule.id,
      ruleCode: rule.rule.code,
      severity: rule.rule.severity,
      quote: candidate.quote,
      turnIndex: grounded.turnIndex,
      startMs: grounded.startMs,
      confidence: Math.max(0, Math.min(1, candidate.confidence)),
      status: "open",
      engine: candidate.engine,
      rationale: candidate.rationale,
      createdAt: config.now.toISOString(),
      policyHash: policy.packHash,
      auditHash: "",
      grounded: true,
      matchedTerm: candidate.matchedTerm,
    };
    const key = `${rule.rule.code}#${grounded.turnIndex}`;
    const existing = byOccurrence.get(key);
    if (!existing || finding.confidence > existing.confidence) {
      byOccurrence.set(key, finding);
    }
  }

  const findings = Array.from(byOccurrence.values()).sort(
    (a, b) => a.startMs - b.startMs || a.ruleCode.localeCompare(b.ruleCode),
  );
  const findingsHash = hashFindings(findings);
  const configHash = engineConfigHash(policy, config);
  const degraded = status === "degraded" || status === "error";
  const engine: Engine = judged ? "hybrid" : "deterministic";
  const auditHash = hashJson({
    callId: envelope.id,
    contentHash: envelope.contentHash,
    policyHash: policy.packHash,
    engineConfigHash: configHash,
    findingsHash,
    engine,
    degraded,
    judgeStatus: status,
  });
  for (const finding of findings) finding.auditHash = auditHash;

  return {
    callId: envelope.id,
    findings,
    engine,
    degraded,
    droppedUngrounded,
    risk,
    judged,
    judgeStatus: status,
    judgeRaw: outcome?.raw ?? null,
    judgeRequestHash: outcome?.requestHash ?? "",
    judgeResponseHash: outcome?.responseHash ?? null,
    auditHash,
    policyHash: policy.packHash,
    engineConfigHash: configHash,
    findingsHash,
    durationMs: Date.now() - started,
  };
}
