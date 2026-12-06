import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Worker } from "node:worker_threads";
import type {
  AuditConfig,
  AuditResult,
  BenchmarkResult,
  CallEnvelope,
  CallEnvelopeDraft,
  Finding,
} from "../core/types";
import { auditEnvelope, defaultAuditConfig, ENGINE_VERSION } from "../core/audit/batch";
import { contentHashForEnvelope } from "../core/canonical";
import { evaluateRuntimeInvariants } from "../core/invariants/engine";
import { generateCalls } from "./generate";
import {
  argNumber,
  argString,
  environmentInfo,
  formatMs,
  isMain,
  parseArgs,
  percentile,
  policyFromArgs,
  table,
} from "./lib";

interface LeanAudit {
  callId: string;
  findings: Finding[];
  auditHash: string;
  engine: AuditResult["engine"];
  degraded: boolean;
  droppedUngrounded: number;
  policyHash: string;
  engineConfigHash: string;
  findingsHash: string;
  durationMs: number;
}

interface WorkerOutput {
  workerId: number;
  latencies: number[];
  audits: LeanAudit[];
  turns: number;
  findings: number;
  ungrounded: number;
  byRule: Record<string, number>;
}

export interface BenchmarkOptions {
  calls: number;
  workers: number;
  seed?: number;
  policyPath?: string;
  out?: string;
  quiet?: boolean;
}

function toEnvelope(draft: CallEnvelopeDraft): CallEnvelope {
  return {
    ...draft,
    contentHash: contentHashForEnvelope(draft),
    receivedAt: new Date().toISOString(),
  };
}

function leanToAudit(audit: LeanAudit): AuditResult {
  return {
    ...audit,
    risk: {
      value: 0,
      reasons: [],
      shouldJudge: false,
      sampled: false,
      threshold: 0,
      sampleRate: 0,
    },
    judged: false,
    judgeStatus: "disabled",
    judgeRaw: null,
    judgeRequestHash: "",
    judgeResponseHash: null,
  };
}

function baseConfig(): AuditConfig {
  return {
    ...defaultAuditConfig(new Date()),
    judgeMode: "null",
    semanticSampleRate: 0,
  };
}

async function runSingleThread(
  calls: CallEnvelopeDraft[],
  policyPath: string,
): Promise<{
  latencies: number[];
  audits: AuditResult[];
  turns: number;
  findings: number;
  ungrounded: number;
  byRule: Record<string, number>;
}> {
  const { loadPolicyFile } = await import("../core/policy/compiler");
  const policy = loadPolicyFile(policyPath);
  const config = baseConfig();
  const latencies: number[] = [];
  const audits: AuditResult[] = [];
  let turns = 0;
  let findings = 0;
  let ungrounded = 0;
  const byRule: Record<string, number> = {};
  for (const draft of calls) {
    const envelope = toEnvelope(draft);
    const start = performance.now();
    const audit = await auditEnvelope(envelope, policy, config);
    latencies.push(performance.now() - start);
    turns += envelope.turns.length;
    findings += audit.findings.length;
    ungrounded += audit.droppedUngrounded;
    for (const finding of audit.findings) {
      byRule[finding.ruleCode] = (byRule[finding.ruleCode] ?? 0) + 1;
    }
    audits.push(audit);
  }
  return { latencies, audits, turns, findings, ungrounded, byRule };
}

async function runWorkers(
  calls: CallEnvelopeDraft[],
  policyPath: string,
  workers: number,
): Promise<{
  latencies: number[];
  audits: AuditResult[];
  turns: number;
  findings: number;
  ungrounded: number;
  byRule: Record<string, number>;
}> {
  const chunks: CallEnvelopeDraft[][] = Array.from({ length: workers }, () => []);
  calls.forEach((call, index) => chunks[index % workers].push(call));
  const config = {
    judgeMode: "null" as const,
    semanticSampleRate: 0,
    riskThreshold: baseConfig().riskThreshold,
    judgeTimeoutMs: baseConfig().judgeTimeoutMs,
    engineVersion: ENGINE_VERSION,
  };

  const outputs = await Promise.all(
    chunks.map(
      (chunk, workerId) =>
        new Promise<WorkerOutput>((resolve, reject) => {
          const worker = new Worker(new URL("./bench-worker.ts", import.meta.url), {
            execArgv: ["--import", "tsx"],
            workerData: { workerId, calls: chunk, policyPath, config },
          });
          worker.once("message", (message: WorkerOutput) => resolve(message));
          worker.once("error", reject);
          worker.once("exit", (code) => {
            if (code !== 0) reject(new Error(`worker ${workerId} exited with ${code}`));
          });
        }),
    ),
  );

  const latencies: number[] = [];
  const audits: AuditResult[] = [];
  let turns = 0;
  let findings = 0;
  let ungrounded = 0;
  const byRule: Record<string, number> = {};
  for (const output of outputs) {
    latencies.push(...output.latencies);
    audits.push(...output.audits.map(leanToAudit));
    turns += output.turns;
    findings += output.findings;
    ungrounded += output.ungrounded;
    for (const [rule, count] of Object.entries(output.byRule)) {
      byRule[rule] = (byRule[rule] ?? 0) + count;
    }
  }
  return { latencies, audits, turns, findings, ungrounded, byRule };
}

function familyStats(
  calls: CallEnvelopeDraft[],
  audits: AuditResult[],
): NonNullable<BenchmarkResult["families"]> {
  const byCall = new Map(audits.map((audit) => [audit.callId, audit]));
  const stats: NonNullable<BenchmarkResult["families"]> = {};
  for (const call of calls) {
    const family = String(call.metadata.family ?? "unknown");
    const entry = (stats[family] ??= {
      calls: 0,
      expected: 0,
      detected: 0,
      falsePositiveCalls: 0,
    });
    entry.calls += 1;
    const labels = Array.isArray(call.metadata.labels)
      ? (call.metadata.labels as string[])
      : [];
    const actual = new Set((byCall.get(call.id)?.findings ?? []).map((finding) => finding.ruleCode));
    entry.expected += labels.length;
    if (labels.every((label) => actual.has(label))) entry.detected += 1;
    if (Array.from(actual).some((code) => !labels.includes(code))) entry.falsePositiveCalls += 1;
  }
  return stats;
}

export async function runBenchmark(options: BenchmarkOptions): Promise<BenchmarkResult> {
  const { policy, path: policyPath } = policyFromArgs({
    policy: options.policyPath ?? "policies/collections-in.v1.json",
  });
  const calls = generateCalls({ calls: options.calls, seed: options.seed ?? 42 });
  const wallStart = performance.now();

  let result: Awaited<ReturnType<typeof runSingleThread>>;
  let workersUsed = 1;
  if (options.workers > 1) {
    try {
      result = await runWorkers(calls, policyPath, options.workers);
      workersUsed = options.workers;
    } catch (error) {
      if (!options.quiet) {
        console.warn(`worker pool unavailable (${(error as Error).message}); falling back to one thread`);
      }
      result = await runSingleThread(calls, policyPath);
    }
  } else {
    result = await runSingleThread(calls, policyPath);
  }

  const wallMs = performance.now() - wallStart;
  const sorted = [...result.latencies].sort((a, b) => a - b);
  const p50 = percentile(sorted, 50);
  const p95 = percentile(sorted, 95);
  const p99 = percentile(sorted, 99);
  const p999 = percentile(sorted, 99.9);
  const max = sorted[sorted.length - 1] ?? 0;

  const invariantReport = await evaluateRuntimeInvariants({
    calls: calls.map(toEnvelope),
    audits: result.audits,
    policy,
    config: baseConfig(),
    p99Ms: p99,
    duplicateIngest: 0,
  });

  const benchmark: BenchmarkResult = {
    generatedAt: new Date().toISOString(),
    calls: options.calls,
    workers: workersUsed,
    wallMs,
    callsPerSec: options.calls / (wallMs / 1000),
    turnsPerSec: result.turns / (wallMs / 1000),
    p50Ms: p50,
    p95Ms: p95,
    p99Ms: p99,
    p999Ms: p999,
    maxMs: max,
    heapUsedMb: Math.round((process.memoryUsage().heapUsed / 1024 ** 2) * 10) / 10,
    invariantViolations: invariantReport.results.filter((entry) => !entry.ok).length,
    ungrounded: result.ungrounded,
    duplicateIngest: 0,
    deterministicFindings: result.findings,
    semanticFindings: 0,
    degraded: 0,
    environment: environmentInfo(),
    policyId: policy.pack.id,
    policyHash: policy.packHash,
    invariants: invariantReport,
    findingsByRule: result.byRule,
    families: familyStats(calls, result.audits),
  };

  const out = path.resolve(
    process.cwd(),
    options.out ?? "benchmarks/results/latest.json",
  );
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(benchmark, null, 2)}\n`, "utf8");

  if (!options.quiet) {
    console.log(`Pramaan benchmark — ${benchmark.calls.toLocaleString()} calls, ${workersUsed} worker(s)`);
    console.log(`policy ${benchmark.policyId} ${benchmark.policyHash.slice(0, 12)}`);
    console.log(
      table(
        [
          ["wall", formatMs(benchmark.wallMs)],
          ["throughput", `${benchmark.callsPerSec.toFixed(1)} calls/s`],
          ["turns", `${benchmark.turnsPerSec.toFixed(0)} turns/s`],
          ["p50", formatMs(p50)],
          ["p95", formatMs(p95)],
          ["p99", formatMs(p99)],
          ["p99.9", formatMs(p999)],
          ["max", formatMs(max)],
          ["findings", benchmark.deterministicFindings],
          ["ungrounded", benchmark.ungrounded],
          ["invariant failures", benchmark.invariantViolations],
          ["heap", `${benchmark.heapUsedMb} MB`],
        ],
        ["metric", "value"],
      ),
    );
    console.log(`wrote ${out}`);
    if (invariantReport.results.some((entry) => !entry.ok)) {
      for (const entry of invariantReport.results.filter((item) => !item.ok)) {
        console.error(`FAIL ${entry.id}: ${entry.detail}`);
      }
    }
  }

  return benchmark;
}

async function main(): Promise<void> {
  const args = parseArgs();
  await runBenchmark({
    calls: argNumber(args, "calls", 100_000),
    workers: argNumber(args, "workers", 1),
    seed: argNumber(args, "seed", 42),
    policyPath: argString(args, "policy", "policies/collections-in.v1.json"),
    out: argString(args, "out", "benchmarks/results/latest.json"),
  });
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
