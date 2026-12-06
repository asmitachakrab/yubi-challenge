import type { CallEnvelope, CompiledPolicy, RiskScore, Severity } from "../types";
import type { RawDeterministicFinding } from "../policy/detectors";
import { normalizeForDetection, sampleHash } from "../canonical";
import { buildTermRegex } from "../policy/compiler";

const SEVERITY_WEIGHT: Record<Severity, number> = {
  critical: 0.95,
  high: 0.75,
  medium: 0.5,
  low: 0.25,
  info: 0.1,
};

const riskRegexCache = new Map<string, RegExp | undefined>();

function riskRegexFor(policy: CompiledPolicy): RegExp | undefined {
  const cached = riskRegexCache.get(policy.packHash);
  if (cached !== undefined || riskRegexCache.has(policy.packHash)) return cached;
  const regex = buildTermRegex(policy.pack.riskTerms ?? []);
  riskRegexCache.set(policy.packHash, regex);
  return regex;
}

/**
 * Risk is a routing signal, not a finding. It decides whether the optional
 * semantic judge is worth spending money on. The deterministic audit already
 * ran on 100% of calls before this function is called.
 */
export function scoreRisk(
  envelope: CallEnvelope,
  policy: CompiledPolicy,
  deterministic: RawDeterministicFinding[],
  threshold: number,
  sampleRate: number,
): RiskScore {
  const reasons: string[] = [];
  let value = 0.05;

  const worst = deterministic.reduce(
    (max, finding) => Math.max(max, SEVERITY_WEIGHT[finding.severity]),
    0,
  );
  if (worst > 0) {
    value = Math.max(value, worst);
    reasons.push(`deterministic finding weight ${worst.toFixed(2)}`);
  }

  const regex = riskRegexFor(policy);
  if (regex) {
    const hit = envelope.turns
      .filter((turn) => turn.role === "agent")
      .map((turn) => normalizeForDetection(turn.text))
      .find((text) => {
        regex.lastIndex = 0;
        return regex.test(text);
      });
    if (hit) {
      value = Math.min(0.99, value + 0.18);
      reasons.push("risk lexicon present in agent speech");
    }
  }

  if (envelope.turns.length >= 12) {
    value = Math.min(0.99, value + 0.05);
    reasons.push("long call");
  }

  const sampled = sampleHash(envelope.id, sampleRate);
  if (sampled) {
    value = Math.min(0.99, value + 0.2);
    reasons.push(`deterministic ${(sampleRate * 100).toFixed(1)}% sample`);
  }

  const hasHighSignal = deterministic.some(
    (finding) => finding.severity === "critical" || finding.severity === "high",
  );
  const shouldJudge = hasHighSignal || value >= threshold || sampled;
  return {
    value: Math.round(value * 1000) / 1000,
    reasons,
    shouldJudge,
    sampled,
    threshold,
    sampleRate,
  };
}
