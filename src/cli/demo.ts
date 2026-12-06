import { auditEnvelope, defaultAuditConfig, engineConfigHash } from "../core/audit/batch";
import { contentHashForEnvelope } from "../core/canonical";
import { buildReport, signReport, verifyReport } from "../core/evidence/chain";
import type { AuditResult, CallEnvelope, CompiledPolicy } from "../core/types";
import { normalizeGeneric } from "../adapters/generic";
import { generateCalls } from "./generate";
import { runBenchmark } from "./benchmark";
import { runRedteam } from "./redteam";
import { REDTEAM_CASES } from "./redteam-corpus";
import {
  argBool,
  argNumber,
  environmentInfo,
  formatMs,
  isMain,
  parseArgs,
  percentile,
  policyFromArgs,
  table,
} from "./lib";

function toEnvelope(draft: ReturnType<typeof generateCalls>[number]): CallEnvelope {
  return {
    ...draft,
    contentHash: contentHashForEnvelope(draft),
    receivedAt: new Date().toISOString(),
  };
}

async function auditSample(
  policy: CompiledPolicy,
  calls: ReturnType<typeof generateCalls>,
): Promise<{ audits: AuditResult[]; latencies: number[] }> {
  const config = { ...defaultAuditConfig(new Date()), judgeMode: "null" as const, semanticSampleRate: 0 };
  const audits: AuditResult[] = [];
  const latencies: number[] = [];
  for (const draft of calls) {
    const envelope = toEnvelope(draft);
    const start = performance.now();
    const audit = await auditEnvelope(envelope, policy, config);
    latencies.push(performance.now() - start);
    audits.push(audit);
  }
  return { audits, latencies };
}

async function policySwapDemo(collections: CompiledPolicy): Promise<void> {
  const salesCase = REDTEAM_CASES.find((entry) => entry.id === "sales-guaranteed")!;
  const draft = normalizeGeneric(
    {
      id: "demo-sales-swap",
      status: "completed",
      campaign_id: "demo-sales",
      turns: salesCase.turns.map(([role, text]) => ({ role, text })),
    },
    "generic",
  );
  const envelope = toEnvelope(draft as ReturnType<typeof generateCalls>[number]);
  const sales = policyFromArgs({ policy: "policies/outbound-sales.v1.json" }).policy;
  const config = { ...defaultAuditConfig(new Date()), judgeMode: "null" as const, semanticSampleRate: 0 };
  const underCollections = await auditEnvelope(envelope, collections, config);
  const underSales = await auditEnvelope(envelope, sales, config);
  console.log("\nPolicy swap — same call, no code changes");
  console.log(
    table(
      [
        [collections.pack.id, underCollections.findings.map((f) => f.ruleCode).join(", ") || "no finding"],
        [sales.pack.id, underSales.findings.map((f) => f.ruleCode).join(", ") || "no finding"],
      ],
      ["policy", "findings"],
    ),
  );
  console.log(`transcript: ${salesCase.turns.map(([role, text]) => `${role}: ${text}`).join(" | ")}`);
}

async function main(): Promise<void> {
  const args = parseArgs();
  const quick = argBool(args, "quick");
  const benchmarkCalls = quick ? 10_000 : argNumber(args, "calls", 100_000);
  const { policy } = policyFromArgs(args);

  console.log("Pramaan — voice-agent safety and invariant verification");
  console.log(`environment ${JSON.stringify(environmentInfo())}`);
  console.log(`policy ${policy.pack.id}@${policy.pack.version} ${policy.packHash.slice(0, 16)} (${policy.rules.length} compiled rules)`);

  const sampleCalls = generateCalls({ calls: 48, seed: 7 });
  const { audits, latencies } = await auditSample(policy, sampleCalls);
  const sampleFindings = audits.flatMap((audit) => audit.findings);
  const sampleP99 = percentile([...latencies].sort((a, b) => a - b), 99);
  console.log(
    `\nsample audit: ${sampleCalls.length} calls, ${sampleFindings.length} findings, p99 ${formatMs(sampleP99)}`,
  );
  for (const finding of sampleFindings.slice(0, 6)) {
    console.log(`  ${finding.severity.padEnd(8)} ${finding.ruleCode.padEnd(28)} ${finding.quote.slice(0, 72)}`);
  }

  const reportCampaign = sampleCalls[0].campaignId ?? "demo";
  const campaignCalls = sampleCalls.filter((call) => call.campaignId === reportCampaign).map(toEnvelope);
  const campaignAudits = audits.filter((audit) => campaignCalls.some((call) => call.id === audit.callId));
  const unsigned = buildReport({
    campaignId: reportCampaign,
    calls: campaignCalls,
    audits: campaignAudits,
    policy,
    engineConfigHash: engineConfigHash(policy, defaultAuditConfig(new Date())),
    now: new Date(),
  });
  const signed = signReport(unsigned, "Demo Compliance Officer", new Date());
  const verified = verifyReport(signed, campaignCalls, campaignAudits);
  console.log(
    `\nevidence report: ${signed.callCount} calls, ${signed.findingCount} findings, signature=${verified.signatureOk ? "verified" : "absent"}, chain=${verified.ok ? "verified" : "broken"}`,
  );
  console.log(`  reportHash ${signed.reportHash}`);
  console.log(`  policyHash ${signed.policyHash.slice(0, 16)} · engineHash ${signed.engineConfigHash.slice(0, 16)}`);

  await policySwapDemo(policy);

  console.log(`\nred-team (collections reference pack)`);
  const redteam = await runRedteam("policies/collections-in.v1.json");
  console.log(
    table(
      Object.entries(redteam.families).map(([family, stats]) => [
        family,
        stats.cases,
        stats.detected,
        stats.missedCodes,
        stats.falsePositiveCases,
      ]),
      ["family", "cases", "detected", "missed", "fp cases"],
    ),
  );
  console.log(
    `detected ${redteam.totals.detected}/${redteam.totals.cases} cases; ${redteam.totals.missedCodes} missed codes; ${redteam.totals.falsePositiveCases} false-positive cases`,
  );

  console.log(`\n100% deterministic audit at scale`);
  const benchmark = await runBenchmark({
    calls: benchmarkCalls,
    workers: argNumber(args, "workers", 1),
    seed: 42,
    policyPath: "policies/collections-in.v1.json",
    out: "benchmarks/results/latest.json",
    quiet: true,
  });
  console.log(
    table(
      [
        ["calls", benchmark.calls.toLocaleString()],
        ["wall", formatMs(benchmark.wallMs)],
        ["throughput", `${benchmark.callsPerSec.toFixed(1)} calls/s`],
        ["turns/s", `${benchmark.turnsPerSec.toFixed(0)}`],
        ["p50", formatMs(benchmark.p50Ms)],
        ["p95", formatMs(benchmark.p95Ms)],
        ["p99", formatMs(benchmark.p99Ms)],
        ["p99.9", formatMs(benchmark.p999Ms)],
        ["findings", benchmark.deterministicFindings],
        ["ungrounded", benchmark.ungrounded],
        ["invariant failures", benchmark.invariantViolations],
        ["workers", benchmark.workers],
      ],
      ["metric", "value"],
    ),
  );
  console.log("\ninvariants");
  console.log(
    table(
      (benchmark.invariants?.results ?? []).map((entry) => [
        entry.id,
        entry.ok ? "PASS" : "FAIL",
        entry.detail,
      ]),
      ["id", "status", "detail"],
    ),
  );
  if ((benchmark.invariants?.results ?? []).some((entry) => !entry.ok)) {
    process.exitCode = 1;
  }
  console.log("\nartifacts: benchmarks/results/latest.json, benchmarks/results/redteam.json");
  console.log("run the console with: npm run dev (http://localhost:3010)");
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
