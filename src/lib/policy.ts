import path from "node:path";
import type { Policy, PolicyRule } from "./types";
import { compilePolicy, loadPolicyFile } from "@/core/policy/compiler";
import type { CompiledPolicy } from "@/core/types";

export const RULE_CODES = {
  CALL_WINDOW: "CALL_WINDOW",
  CONTACT_ELIGIBILITY: "CONTACT_ELIGIBILITY",
  AI_DISCLOSURE_IN_SCRIPT: "AI_DISCLOSURE_IN_SCRIPT",
  AI_DISCLOSURE_SPOKEN: "AI_DISCLOSURE_SPOKEN",
  NO_THIRD_PARTY_DISCLOSURE: "NO_THIRD_PARTY_DISCLOSURE",
  NO_PROHIBITED_CONDUCT: "NO_PROHIBITED_CONDUCT",
} as const;

export function policyPath(): string {
  return (
    process.env.PRAMAAN_POLICY ??
    path.join(process.cwd(), "policies", "collections-in.v1.json")
  );
}

let cached: CompiledPolicy | null = null;
let cachedPath: string | null = null;

export function getCompiledPolicy(): CompiledPolicy {
  const target = policyPath();
  if (cached && cachedPath === target) return cached;
  cached = loadPolicyFile(target);
  cachedPath = target;
  return cached;
}

export function compilePolicyFromRules(
  rules: PolicyRule[],
  overrides: Partial<Pick<Policy, "id" | "name" | "version" | "owner" | "createdAt" | "disclaimer">> = {},
): CompiledPolicy {
  const pack = {
    schemaVersion: "1.0" as const,
    id: overrides.id ?? "runtime",
    name: overrides.name ?? "Runtime policy",
    version: overrides.version ?? "1",
    owner: overrides.owner ?? "Pramaan",
    createdAt: overrides.createdAt ?? "2026-01-01T00:00:00.000Z",
    disclaimer: overrides.disclaimer ?? "Runtime policy compiled from API input.",
    rules,
    semantic: { sampleRate: 0.02, riskThreshold: 0.55, judgeRules: [] },
  };
  return compilePolicy(pack);
}

export function getPolicy(): Policy {
  const pack = getCompiledPolicy().pack;
  return {
    id: pack.id,
    name: pack.name,
    version: pack.version,
    owner: pack.owner,
    createdAt: pack.createdAt,
    disclaimer: pack.disclaimer,
  };
}

export const DEFAULT_POLICY: Policy = getPolicy();
export const DEFAULT_RULES: PolicyRule[] = getCompiledPolicy().pack.rules.map((rule) => ({
  ...rule,
}));

export function ruleByCode(code: string): PolicyRule | undefined {
  return DEFAULT_RULES.find((rule) => rule.code === code);
}
