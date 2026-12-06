import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type {
  CompiledPolicy,
  CompiledRule,
  DetectorConfig,
  PolicyPack,
  PolicyRule,
} from "../types";
import { hashPolicyPack } from "../canonical";
import { parsePolicyPack } from "./schema";

export const COMPILER_VERSION = "pramaan-policy-compiler/1.0.0";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * One alternation per term group, longest first, bounded by Unicode
 * letter/number boundaries. This replaces dozens of per-turn regex tests with
 * a single pass and avoids "fir" matching "confirm".
 */
export function buildTermRegex(terms: string[], flags = "iu"): RegExp | undefined {
  const cleaned = Array.from(new Set(terms.map((term) => term.trim()).filter(Boolean))).sort(
    (a, b) => b.length - a.length,
  );
  if (cleaned.length === 0) return undefined;
  const body = cleaned.map(escapeRegex).join("|");
  return new RegExp(`(?<![\\p{L}\\p{N}])(${body})(?![\\p{L}\\p{N}])`, flags);
}

function buildPatternRegex(patterns: string[], flags = "iu"): RegExp | undefined {
  if (patterns.length === 0) return undefined;
  const uniqueFlags = Array.from(new Set(`${flags}u`.split(""))).join("");
  return new RegExp(`(?:${patterns.map((pattern) => `(?:${pattern})`).join("|")})`, uniqueFlags);
}

function compileRule(rule: PolicyRule): CompiledRule {
  const detector: DetectorConfig = rule.detector;
  const compiled: CompiledRule = { rule };
  try {
    compiled.termRegex = buildTermRegex(detector.terms ?? []);
    compiled.patternRegex = buildPatternRegex(detector.patterns ?? [], detector.flags ?? "iu");
    compiled.negationRegex = buildTermRegex(detector.negationTerms ?? []);
    compiled.verificationRegex = buildTermRegex(detector.verificationTerms ?? []);
    compiled.sensitiveRegex = buildTermRegex(detector.sensitiveTerms ?? []);
    compiled.thirdPartyRegex = buildTermRegex(detector.thirdPartyTerms ?? []);
    compiled.threatRegex = buildTermRegex(detector.threatTerms ?? []);
    compiled.falseLegalRegex = buildTermRegex(detector.falseLegalTerms ?? []);
    compiled.abuseRegex = buildTermRegex(detector.abuseTerms ?? []);
    compiled.optOutRegex = buildTermRegex(detector.optOutTerms ?? []);
    compiled.pressureRegex = buildTermRegex(detector.pressureTerms ?? []);
    compiled.aRegex = buildTermRegex(detector.aTerms ?? []);
    compiled.bRegex = buildTermRegex(detector.bTerms ?? []);
    if (detector.amountPattern) {
      compiled.amountRegex = new RegExp(detector.amountPattern, "iu");
    }
  } catch (error) {
    throw new Error(
      `rule ${rule.code} could not compile its matchers: ${(error as Error).message}`,
    );
  }
  return compiled;
}

export function compilePolicy(input: unknown): CompiledPolicy {
  const pack = parsePolicyPack(input);
  const rules = pack.rules.filter((rule) => rule.enabled !== false).map(compileRule);
  const ruleByCode = new Map(rules.map((rule) => [rule.rule.code, rule]));
  const semantic = {
    sampleRate: pack.semantic?.sampleRate ?? 0.02,
    riskThreshold: pack.semantic?.riskThreshold ?? 0.55,
    judgeRules: pack.semantic?.judgeRules ?? rules
      .filter((rule) => rule.rule.kind === "semantic")
      .map((rule) => rule.rule.code),
  };
  return {
    pack,
    packHash: hashPolicyPack(pack),
    compilerVersion: COMPILER_VERSION,
    rules,
    ruleByCode,
    semantic,
  };
}

export function loadPolicyFile(filePath: string): CompiledPolicy {
  const raw = readFileSync(filePath, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`policy file ${filePath} is not valid JSON: ${(error as Error).message}`);
  }
  return compilePolicy(parsed);
}

export function listPolicyFiles(directory: string): string[] {
  try {
    return readdirSync(directory)
      .filter((entry) => entry.endsWith(".json") && !entry.startsWith("schema"))
      .sort()
      .map((entry) => path.join(directory, entry));
  } catch {
    return [];
  }
}

export function policySummary(pack: PolicyPack): string {
  return `${pack.id}@${pack.version} (${pack.rules.length} rules, ${pack.rules.filter((rule) => rule.kind === "semantic").length} semantic)`;
}
