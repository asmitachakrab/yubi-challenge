import { readFileSync } from "node:fs";
import path from "node:path";
import { loadPolicyFile, listPolicyFiles } from "@/core/policy/compiler";
import { defaultAuditConfig, engineConfigHash } from "@/core/audit/batch";
import { judgeFromEnv } from "@/core/audit/judge";
import { contentHashForEnvelope } from "@/core/canonical";
import { StreamingAuditor } from "@/core/audit/stream";
import { BoundedQueue } from "@/core/queue/bounded";
import { AppendOnlyJsonl } from "@/core/storage/append-log";
import { DialGateway } from "@/core/ingest/dial";
import { IngestGateway } from "@/core/ingest/gateway";
import type {
  AuditResult,
  CallEnvelope,
  CallEnvelopeDraft,
  CompiledPolicy,
  IngestReceipt,
  InvariantReport,
  QueueStats,
} from "@/core/types";

const DEFAULT_POLICY = "policies/collections-in.v1.json";

interface LiveSession {
  auditor: StreamingAuditor;
  campaignId: string;
}

export interface Runtime {
  policy: CompiledPolicy;
  policyPath: string;
  gateway: IngestGateway;
  dial: DialGateway;
  calls: Map<string, CallEnvelope>;
  audits: Map<string, AuditResult>;
  live: Map<string, LiveSession>;
  ingest(draft: CallEnvelopeDraft): Promise<{ receipt: IngestReceipt; audit: AuditResult | null }>;
  ingestBatch(drafts: CallEnvelopeDraft[]): Promise<{ receipts: IngestReceipt[]; audits: AuditResult[] }>;
  startLive(callId: string, campaignId?: string): void;
  addLiveTurn(callId: string, role: "agent" | "user", text: string, startMs: number): ReturnType<StreamingAuditor["addTurn"]>;
  finalizeLive(callId: string): Promise<Awaited<ReturnType<StreamingAuditor["finalize"]>>> | null;
  listPolicies(): { id: string; name: string; version: string; hash: string; path: string; rules: number }[];
  queueStats(): QueueStats;
  invariants(): InvariantReport | null;
  scale(): unknown;
  redteam(): unknown;
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

function createRuntime(): Runtime {
  const envPath = process.env.PRAMAAN_POLICY ?? DEFAULT_POLICY;
  const policyPath = path.resolve(process.cwd(), envPath);
  const policy = loadPolicyFile(policyPath);
  const config = defaultAuditConfig(new Date());
  const judge = config.judgeMode === "openai-compatible" ? judgeFromEnv() ?? undefined : undefined;
  const queue = new BoundedQueue<CallEnvelope>(
    Number(process.env.PRAMAAN_QUEUE_CAPACITY ?? 10_000),
    new AppendOnlyJsonl<CallEnvelope>(
      path.resolve(process.cwd(), process.env.PRAMAAN_EVIDENCE_LOG ?? "data/evidence-spool.jsonl"),
    ),
  );
  const dial = new DialGateway();
  const calls = new Map<string, CallEnvelope>();
  const audits = new Map<string, AuditResult>();
  const gateway = new IngestGateway({
    policy,
    config,
    judge,
    queue,
    onAudit: (audit, envelope) => {
      audits.set(audit.callId, audit);
      calls.set(envelope.id, envelope);
      if (audit.findings.some((finding) => finding.severity === "critical")) {
        dial.trip(envelope.campaignId ?? envelope.agentId ?? "default", "critical finding");
      }
    },
  });

  const live = new Map<string, LiveSession>();

  function startLive(callId: string, campaignId = "live-campaign"): void {
    if (live.has(callId)) return;
    live.set(callId, {
      campaignId,
      auditor: new StreamingAuditor(
        {
          id: callId,
          provider: "live",
          agentId: "live-agent",
          campaignId,
          contactRef: `live-${callId}`,
          startedAt: new Date().toISOString(),
          metadata: { source: "live-monitor" },
        },
        policy,
        config,
        judge,
      ),
    });
  }

  async function ingest(
    draft: CallEnvelopeDraft,
  ): Promise<{ receipt: IngestReceipt; audit: AuditResult | null }> {
    const receipt = await gateway.ingest(draft);
    if (!receipt.accepted) return { receipt, audit: null };
    const drained = await gateway.drain();
    const envelope: CallEnvelope = {
      ...draft,
      contentHash: contentHashForEnvelope(draft),
      receivedAt: new Date().toISOString(),
    };
    calls.set(envelope.id, envelope);
    const audit = drained.find((entry) => entry.callId === draft.id) ?? null;
    return { receipt, audit };
  }

  return {
    policy,
    policyPath,
    gateway,
    dial,
    calls,
    audits,
    live,
    ingest,
    async ingestBatch(drafts) {
      const receipts: IngestReceipt[] = [];
      for (const draft of drafts) {
        receipts.push(await gateway.ingest(draft));
      }
      const audits = await gateway.drain();
      for (const draft of drafts) {
        const envelope: CallEnvelope = {
          ...draft,
          contentHash: contentHashForEnvelope(draft),
          receivedAt: new Date().toISOString(),
        };
        calls.set(envelope.id, envelope);
      }
      return { receipts, audits };
    },
    startLive,
    addLiveTurn(callId, role, text, startMs) {
      startLive(callId);
      const session = live.get(callId)!;
      const alert = session.auditor.addTurn(role, text, startMs);
      if (alert.critical) dial.trip(session.campaignId, "critical live finding");
      return alert;
    },
    finalizeLive(callId) {
      const session = live.get(callId);
      if (!session) return null;
      return session.auditor.finalize().then((result) => {
        calls.set(callId, session.auditor.toEnvelope());
        audits.set(callId, result.audit);
        return result;
      });
    },
    listPolicies() {
      return listPolicyFiles(path.join(process.cwd(), "policies")).map((file) => {
        const pack = loadPolicyFile(file);
        return {
          id: pack.pack.id,
          name: pack.pack.name,
          version: pack.pack.version,
          hash: pack.packHash,
          path: path.relative(process.cwd(), file),
          rules: pack.rules.length,
        };
      });
    },
    queueStats() {
      return queue.stats();
    },
    invariants() {
      const latest = readJson<{ invariants?: InvariantReport }>(
        path.resolve(process.cwd(), "benchmarks/results/latest.json"),
      );
      return latest?.invariants ?? null;
    },
    scale() {
      return readJson<unknown>(path.resolve(process.cwd(), "benchmarks/results/latest.json"));
    },
    redteam() {
      return readJson<unknown>(path.resolve(process.cwd(), "benchmarks/results/redteam.json"));
    },
  };
}

const globalForRuntime = globalThis as typeof globalThis & {
  __pramaanRuntime?: Runtime;
};

export function runtime(): Runtime {
  if (!globalForRuntime.__pramaanRuntime) {
    globalForRuntime.__pramaanRuntime = createRuntime();
  }
  return globalForRuntime.__pramaanRuntime;
}

export function resetRuntime(): Runtime {
  globalForRuntime.__pramaanRuntime = createRuntime();
  return globalForRuntime.__pramaanRuntime;
}

export function runtimeEngineHash(): string {
  const active = runtime();
  return engineConfigHash(active.policy, defaultAuditConfig(new Date()));
}
