import type { PolicyRule, RawFinding, Turn } from "../types";
import type { CallEnvelope, PolicyPack } from "@/core/types";
import { compilePolicy } from "@/core/policy/compiler";
import { scanDeterministic } from "@/core/policy/detectors";

function toEnvelope(turns: Turn[]): CallEnvelope {
  const last = turns[turns.length - 1];
  return {
    id: "internal-audit",
    provider: "generic",
    agentId: null,
    campaignId: null,
    contactRef: null,
    startedAt: last ? new Date(last.startMs).toISOString() : new Date(0).toISOString(),
    endedAt: last ? new Date(last.endMs).toISOString() : null,
    status: "completed",
    turns,
    recordingUrl: null,
    metadata: {},
    contentHash: "",
    receivedAt: new Date(0).toISOString(),
  };
}

function toPack(rules: PolicyRule[]): PolicyPack {
  return {
    schemaVersion: "1.0",
    id: "runtime",
    name: "Runtime policy",
    version: "1",
    owner: "Pramaan",
    createdAt: "2026-01-01T00:00:00.000Z",
    disclaimer: "Runtime policy.",
    rules: rules as unknown as PolicyPack["rules"],
    semantic: { sampleRate: 0.02, riskThreshold: 0.55, judgeRules: [] },
  };
}

/**
 * Compatibility wrapper for the original Pramaan API. The real detector
 * engine lives in src/core/policy/detectors.ts and is compiled from a policy
 * pack; this function lets the existing UI and regression suite keep the same
 * call shape.
 */
export function scanPostCall(turns: Turn[], rules: PolicyRule[]): RawFinding[] {
  const compiled = compilePolicy(toPack(rules));
  return scanDeterministic(toEnvelope(turns), compiled).map((finding) => ({
    ruleCode: finding.ruleCode,
    severity: finding.severity,
    quote: finding.quote,
    turnIndex: finding.turnIndex,
    confidence: finding.confidence,
    rationale: finding.rationale,
  }));
}
