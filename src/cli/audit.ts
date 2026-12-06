import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { auditEnvelope, defaultAuditConfig } from "../core/audit/batch";
import { judgeFromEnv } from "../core/audit/judge";
import { contentHashForEnvelope } from "../core/canonical";
import type { AuditResult, CallEnvelope, CallEnvelopeDraft } from "../core/types";
import { normalizeProvider } from "../adapters";
import {
  argNumber,
  argString,
  isMain,
  parseArgs,
  percentile,
  policyFromArgs,
} from "./lib";

function toEnvelope(draft: CallEnvelopeDraft): CallEnvelope {
  return {
    ...draft,
    contentHash: contentHashForEnvelope(draft),
    receivedAt: new Date().toISOString(),
  };
}

async function main(): Promise<void> {
  const args = parseArgs();
  const input = argString(args, "in", "");
  if (!input) {
    console.error("usage: npm run audit -- --in corpus.jsonl [--out results.jsonl] [--policy policies/collections-in.v1.json]");
    process.exit(1);
  }
  const provider = argString(args, "provider", "generic") as CallEnvelopeDraft["provider"];
  const limit = argNumber(args, "limit", Number.MAX_SAFE_INTEGER);
  const { policy } = policyFromArgs(args);
  const config = defaultAuditConfig(new Date());
  const judge = config.judgeMode === "openai-compatible" ? judgeFromEnv() ?? undefined : undefined;
  const raw = await readFile(path.resolve(process.cwd(), input), "utf8");
  const lines = raw
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(0, limit);

  const results: AuditResult[] = [];
  const latencies: number[] = [];
  let findings = 0;
  let ungrounded = 0;
  let degraded = 0;
  for (const line of lines) {
    const draft = normalizeProvider(JSON.parse(line), provider);
    const envelope = toEnvelope(draft);
    const start = performance.now();
    const audit = await auditEnvelope(envelope, policy, config, judge);
    latencies.push(performance.now() - start);
    findings += audit.findings.length;
    ungrounded += audit.droppedUngrounded;
    if (audit.degraded) degraded += 1;
    results.push(audit);
  }

  const summary = {
    calls: results.length,
    findings,
    ungrounded,
    degraded,
    policyId: policy.pack.id,
    policyHash: policy.packHash,
    p50Ms: percentile([...latencies].sort((a, b) => a - b), 50),
    p99Ms: percentile([...latencies].sort((a, b) => a - b), 99),
  };
  console.log(JSON.stringify(summary, null, 2));

  const out = argString(args, "out", "");
  if (out) {
    const target = path.resolve(process.cwd(), out);
    await writeFile(target, results.map((result) => JSON.stringify(result)).join("\n") + "\n", "utf8");
    console.log(`wrote ${target}`);
  }
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
