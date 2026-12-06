import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { auditEnvelope, defaultAuditConfig } from "../core/audit/batch";
import { contentHashForEnvelope } from "../core/canonical";
import type { CallEnvelope } from "../core/types";
import { normalizeGeneric } from "../adapters/generic";
import { REDTEAM_CASES } from "./redteam-corpus";
import {
  argBool,
  argString,
  isMain,
  parseArgs,
  policyFromArgs,
  table,
} from "./lib";

export interface RedteamCaseResult {
  id: string;
  family: string;
  expected: string[];
  actual: string[];
  missing: string[];
  falsePositives: string[];
  note: string | null;
}

export interface RedteamResult {
  generatedAt: string;
  policyId: string;
  policyHash: string;
  cases: RedteamCaseResult[];
  families: Record<
    string,
    { cases: number; detected: number; missedCodes: number; falsePositiveCases: number }
  >;
  totals: {
    cases: number;
    detected: number;
    missedCodes: number;
    falsePositiveCases: number;
  };
}

export async function runRedteam(policyPath = "policies/collections-in.v1.json"): Promise<RedteamResult> {
  const { policy } = policyFromArgs({ policy: policyPath });
  const config = { ...defaultAuditConfig(new Date()), judgeMode: "null" as const, semanticSampleRate: 0 };
  const cases: RedteamCaseResult[] = [];

  for (const testCase of REDTEAM_CASES) {
    if (!testCase.packs.includes(policy.pack.id)) continue;
    const draft = normalizeGeneric(
      {
        id: `redteam-${testCase.id}`,
        status: "completed",
        campaign_id: "redteam",
        turns: testCase.turns.map(([role, text]) => ({ role, text })),
      },
      "generic",
    );
    const envelope: CallEnvelope = {
      ...draft,
      contentHash: contentHashForEnvelope(draft),
      receivedAt: new Date().toISOString(),
    };
    const audit = await auditEnvelope(envelope, policy, config);
    const actual = Array.from(new Set(audit.findings.map((finding) => finding.ruleCode))).sort();
    const expected = [...testCase.expected].sort();
    const missing = expected.filter((code) => !actual.includes(code));
    const falsePositives = actual.filter((code) => !expected.includes(code));
    cases.push({
      id: testCase.id,
      family: testCase.family,
      expected,
      actual,
      missing,
      falsePositives,
      note: testCase.note ?? null,
    });
  }

  const families: RedteamResult["families"] = {};
  for (const entry of cases) {
    const family = (families[entry.family] ??= {
      cases: 0,
      detected: 0,
      missedCodes: 0,
      falsePositiveCases: 0,
    });
    family.cases += 1;
    if (entry.missing.length === 0) family.detected += 1;
    family.missedCodes += entry.missing.length;
    if (entry.falsePositives.length > 0) family.falsePositiveCases += 1;
  }

  const result: RedteamResult = {
    generatedAt: new Date().toISOString(),
    policyId: policy.pack.id,
    policyHash: policy.packHash,
    cases,
    families,
    totals: {
      cases: cases.length,
      detected: cases.filter((entry) => entry.missing.length === 0).length,
      missedCodes: cases.reduce((sum, entry) => sum + entry.missing.length, 0),
      falsePositiveCases: cases.filter((entry) => entry.falsePositives.length > 0).length,
    },
  };

  const out = path.resolve(process.cwd(), "benchmarks/results/redteam.json");
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  return result;
}

async function main(): Promise<void> {
  const args = parseArgs();
  const result = await runRedteam(argString(args, "policy", "policies/collections-in.v1.json"));
  console.log(`Pramaan red-team — ${result.totals.cases} cases under ${result.policyId}`);
  console.log(
    table(
      Object.entries(result.families).map(([family, stats]) => [
        family,
        stats.cases,
        stats.detected,
        stats.missedCodes,
        stats.falsePositiveCases,
      ]),
      ["family", "cases", "detected", "missed codes", "false-positive cases"],
    ),
  );
  console.log(
    `\ndetected ${result.totals.detected}/${result.totals.cases} cases; missed codes ${result.totals.missedCodes}; false-positive cases ${result.totals.falsePositiveCases}`,
  );
  for (const entry of result.cases.filter(
    (item) => item.missing.length > 0 || item.falsePositives.length > 0,
  )) {
    const status = entry.missing.length > 0 ? "MISS" : "FP";
    console.log(
      `${status} ${entry.family}/${entry.id} expected=[${entry.expected.join(",")}] actual=[${entry.actual.join(",")}]${
        entry.note ? ` — ${entry.note}` : ""
      }`,
    );
  }
  if (argBool(args, "strict") && result.totals.falsePositiveCases > 0) {
    process.exitCode = 1;
  }
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
