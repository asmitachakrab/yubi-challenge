import type { InvariantId } from "../types";

export interface InvariantDefinition {
  id: InvariantId;
  title: string;
  statement: string;
  enforcement: string;
  test: string;
}

export const INVARIANTS: InvariantDefinition[] = [
  {
    id: "I1",
    title: "Exactly-once audit",
    statement: "Every completed call is audited exactly once; no silent drops.",
    enforcement: "Ingest receipt + audit ledger keyed by execution id and content hash; reconciliation sweep.",
    test: "Duplicate ingest, crash/restart, missing-audit reconciliation.",
  },
  {
    id: "I2",
    title: "Grounded findings only",
    statement: "Every finding quote is canonicalised-verbatim in a single agent turn; zero ungrounded findings are emitted.",
    enforcement: "Finding store boundary rejects ungrounded candidates; audit records dropped count.",
    test: "Property test over random turns and quotes; malformed judge output.",
  },
  {
    id: "I3",
    title: "Deterministic findings hash",
    statement: "Same call + policy + engine config produces the same findings hash for the deterministic tier; hybrid replay uses recorded judge output.",
    enforcement: "Canonical JSON, stable finding fields, recorded judge response hash.",
    test: "Run twice; replay from recorded output; policy swap changes a separate hash.",
  },
  {
    id: "I4",
    title: "Fail-closed semantic degradation",
    statement: "Judge timeout, 500, malformed JSON, or prompt injection cannot stop the deterministic audit; the call is marked degraded.",
    enforcement: "Judge plugin timeout + schema validation; deterministic floor always runs.",
    test: "Fault-injection judge returning timeout, 500, and malformed JSON.",
  },
  {
    id: "I5",
    title: "Breaker before next dial",
    statement: "A critical finding pauses the campaign/agent before the next dial; no post-pause dial occurs.",
    enforcement: "DialGateway checks breaker epoch atomically at the dial boundary.",
    test: "Trip breaker, then attempt concurrent dials; postPauseDials must be zero.",
  },
  {
    id: "I6",
    title: "Evidence chain integrity",
    statement: "The evidence chain recomputes; deletion is detected; reviewer status cannot alter hashes; policy and engine hashes are bound.",
    enforcement: "Hash-chained chain entries + signed report manifest.",
    test: "Mutate transcript, finding, policy hash, or signature; verification fails.",
  },
  {
    id: "I7",
    title: "No raw PII in telemetry",
    statement: "No raw phone number or transcript appears in logs or metrics; masking and hashing are enforced.",
    enforcement: "Redacting logger, hashed contact references, metrics labels only on call ids.",
    test: "PII canary through telemetry and redaction helpers.",
  },
  {
    id: "I8",
    title: "Stream/batch equivalence",
    statement: "Streaming audit and batch audit produce the same findings for every finalised prefix.",
    enforcement: "Streaming state machine + finalize() equality assertion.",
    test: "Property test over random turn prefixes.",
  },
  {
    id: "I9",
    title: "Explicit backpressure",
    statement: "Queue overflow produces explicit backpressure or a durable enqueue; it never silently drops work.",
    enforcement: "Bounded queue + JSONL spool + 429/503 at the API boundary.",
    test: "Overflow a capacity-1 queue and assert dropped === 0 and spooled === 1.",
  },
  {
    id: "I10",
    title: "Latency budget at peak",
    statement: "Deterministic p99 audit latency stays under budget at 4× observed peak.",
    enforcement: "Benchmark histogram + runtime metrics.",
    test: "100k-call benchmark; assert p99 <= 100 ms per call.",
  },
];

export function invariantDefinition(id: InvariantId): InvariantDefinition {
  const found = INVARIANTS.find((entry) => entry.id === id);
  if (!found) throw new Error(`unknown invariant ${id}`);
  return found;
}
