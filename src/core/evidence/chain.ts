import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  AuditResult,
  CallEnvelope,
  ChainEntry,
  CompiledPolicy,
  Finding,
  Report,
  ReportManifest,
} from "../types";
import { hashFindings, hashJson, hashTranscript, sha256 } from "../canonical";

export interface BuildReportInput {
  campaignId: string;
  calls: CallEnvelope[];
  audits: AuditResult[];
  policy: CompiledPolicy;
  engineConfigHash: string;
  auditRunId?: string;
  now?: Date;
}

export interface VerifyResult {
  ok: boolean;
  problems: string[];
  staleCount: number;
  signatureOk: boolean | null;
}

function signingKey(): string {
  return process.env.PRAMAAN_SIGNING_KEY ?? "pramaan-development-signing-key";
}

function keyId(): string {
  return `hmac-sha256:${sha256(signingKey()).slice(0, 12)}`;
}

function signHash(hash: string): string {
  return createHmac("sha256", signingKey()).update(hash, "utf8").digest("hex");
}

function signedDigest(
  report: Omit<Report, "reportHash" | "signature" | "keyId"> & {
    reportHash?: string;
    signature?: string | null;
    keyId?: string | null;
  },
): string {
  return hashJson({
    campaignId: report.campaignId,
    periodStart: report.periodStart,
    periodEnd: report.periodEnd,
    generatedAt: report.generatedAt,
    callCount: report.callCount,
    findingCount: report.findingCount,
    openCount: report.openCount,
    criticalCount: report.criticalCount,
    lastHash: report.chain.length > 0 ? report.chain[report.chain.length - 1].hash : "GENESIS",
    policyVersion: report.policyVersion,
    policyHash: report.policyHash,
    engineConfigHash: report.engineConfigHash,
    engine: report.engine,
    manifest: report.manifest,
    signedBy: report.signedBy,
    signedAt: report.signedAt,
  });
}

function buildChain(
  calls: CallEnvelope[],
  audits: Map<string, AuditResult>,
  policyHash: string,
  engineConfigHash: string,
): ChainEntry[] {
  const ordered = [...calls].sort((a, b) =>
    `${a.startedAt}:${a.id}`.localeCompare(`${b.startedAt}:${b.id}`),
  );
  let prevHash = "GENESIS";
  const chain: ChainEntry[] = [];
  for (const [index, call] of ordered.entries()) {
    const audit = audits.get(call.id);
    if (!audit) {
      throw new Error(`invariant I1 violated: call ${call.id} has no audit`);
    }
    const findingsHash = hashFindings(audit.findings);
    const entry: ChainEntry = {
      seq: index + 1,
      callId: call.id,
      contentHash: call.contentHash,
      transcriptHash: hashTranscript(call.turns),
      findingsHash,
      auditHash: audit.auditHash,
      policyHash,
      engineConfigHash,
      prevHash,
      hash: "",
    };
    entry.hash = hashJson({
      seq: entry.seq,
      callId: entry.callId,
      contentHash: entry.contentHash,
      transcriptHash: entry.transcriptHash,
      findingsHash: entry.findingsHash,
      auditHash: entry.auditHash,
      policyHash: entry.policyHash,
      engineConfigHash: entry.engineConfigHash,
      prevHash: entry.prevHash,
    });
    prevHash = entry.hash;
    chain.push(entry);
  }
  return chain;
}

function engineFor(audits: AuditResult[]): string {
  if (audits.length === 0) return "none";
  const engines = new Set(audits.map((audit) => audit.engine));
  if (engines.size === 1) return Array.from(engines)[0] as string;
  return "mixed";
}

export function buildReport(input: BuildReportInput): Report {
  const now = input.now ?? new Date();
  const eligible = input.calls.filter(
    (call) => call.campaignId === input.campaignId && call.status === "completed",
  );
  const auditMap = new Map(input.audits.map((audit) => [audit.callId, audit]));
  const scopedAudits = eligible
    .map((call) => auditMap.get(call.id))
    .filter((audit): audit is AuditResult => Boolean(audit));
  const chain = buildChain(eligible, auditMap, input.policy.packHash, input.engineConfigHash);
  const findings: Finding[] = scopedAudits.flatMap((audit) => audit.findings);

  const periodStart =
    eligible.length > 0
      ? eligible.reduce(
          (min, call) => (call.startedAt < min ? call.startedAt : min),
          eligible[0].startedAt,
        )
      : now.toISOString();
  const periodEnd =
    eligible.length > 0
      ? eligible.reduce(
          (max, call) => (call.startedAt > max ? call.startedAt : max),
          eligible[0].startedAt,
        )
      : now.toISOString();

  const manifest: ReportManifest = {
    auditRunId: input.auditRunId ?? `run-${now.getTime()}`,
    policyId: input.policy.pack.id,
    policyVersion: input.policy.pack.version,
    policyHash: input.policy.packHash,
    engineConfigHash: input.engineConfigHash,
    compilerVersion: input.policy.compilerVersion,
    semanticSampleRate: input.policy.semantic.sampleRate,
    judgeMode: process.env.PRAMAAN_JUDGE ?? "null",
  };

  const base: Omit<Report, "reportHash" | "signature" | "keyId"> = {
    id: `rpt-${input.campaignId}-${now.getTime()}`,
    campaignId: input.campaignId,
    periodStart,
    periodEnd,
    generatedAt: now.toISOString(),
    callCount: eligible.length,
    findingCount: findings.length,
    openCount: findings.filter((finding) => finding.status === "open").length,
    criticalCount: findings.filter((finding) => finding.severity === "critical").length,
    chain,
    signedBy: null,
    signedAt: null,
    engine: engineFor(scopedAudits),
    policyVersion: input.policy.pack.version,
    policyHash: input.policy.packHash,
    engineConfigHash: input.engineConfigHash,
    manifest,
  };

  return {
    ...base,
    reportHash: signedDigest(base),
    signature: null,
    keyId: null,
  };
}

export function signReport(report: Report, signedBy: string, now: Date = new Date()): Report {
  const next: Report = {
    ...report,
    signedBy,
    signedAt: now.toISOString(),
    signature: null,
    keyId: null,
  };
  const reportHash = signedDigest(next);
  return {
    ...next,
    reportHash,
    signature: signHash(reportHash),
    keyId: keyId(),
  };
}

export function verifySignature(report: Report): boolean | null {
  if (!report.signature) return null;
  const expected = signHash(report.reportHash);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(report.signature, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function verifyReport(
  report: Report,
  calls: CallEnvelope[],
  audits: AuditResult[],
): VerifyResult {
  const problems: string[] = [];
  const eligible = calls.filter(
    (call) => call.campaignId === report.campaignId && call.status === "completed",
  );
  const auditMap = new Map(audits.map((audit) => [audit.callId, audit]));
  let chain: ChainEntry[] = [];
  try {
    chain = buildChain(eligible, auditMap, report.policyHash, report.engineConfigHash);
  } catch (error) {
    problems.push((error as Error).message);
  }

  let staleCount = 0;
  if (chain.length > report.chain.length) {
    staleCount = chain.length - report.chain.length;
  } else if (chain.length < report.chain.length) {
    problems.push(
      `stored chain has ${report.chain.length} calls but only ${chain.length} exist now — a call may have been removed`,
    );
  }

  const length = Math.min(chain.length, report.chain.length);
  for (let i = 0; i < length; i += 1) {
    const expected = chain[i];
    const actual = report.chain[i];
    if (
      expected.callId !== actual.callId ||
      expected.contentHash !== actual.contentHash ||
      expected.transcriptHash !== actual.transcriptHash ||
      expected.findingsHash !== actual.findingsHash ||
      expected.auditHash !== actual.auditHash ||
      expected.prevHash !== actual.prevHash ||
      expected.hash !== actual.hash
    ) {
      problems.push(`chain entry ${i} (${actual.callId}) does not recompute`);
      break;
    }
  }

  const recomputed = signedDigest(report);
  if (recomputed !== report.reportHash) {
    problems.push("report hash does not match the stored report");
  }
  const signatureOk = verifySignature(report);
  if (signatureOk === false) problems.push("report signature does not verify");

  return { ok: problems.length === 0, problems, staleCount, signatureOk };
}
