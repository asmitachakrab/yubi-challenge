Submission Header: Problem 4 â€“ AI Voice Agent Safety & Invariant Verification
Candidate Name: Asmita Chakraborty
Institution & Roll Identifier: VIT-AP University | 23BCE7149
GitHub Repository Link: https://github.com/udii05/yubi-challenge
Target Commit Hash: 740d0107054323fe4db7fb0d42c4efc177a8fe7d

## 1. Problem Definition

A lender runs 100,000 autonomous voice calls a day. Compliance samples 2% and hopes. Pramaan audits 100% for policy and safety violations, emits grounded evidence, and stops a campaign before the next dial on a critical finding. It enforces customer-authored policy, not legal advice.

## 2. Solution Approach with usecase

- Ingest: provider-agnostic webhook/JSONL â†’ canonical `CallEnvelope` + content hash.
- Idempotency: execution id + content hash = one audit; same id + different content = quarantine.
- Audit: deterministic detectors on 100%; a risk scorer routes high-risk calls and a deterministic 2% sample to the optional semantic judge; every quote must ground in one agent turn.
- Enforce: a critical finding trips the breaker; the dial gateway checks the epoch atomically before the next dial.
- Prove: content/transcript/findings/audit/policy/engine hashes chain into a signed, re-verifiable report.

Trade-off: the deterministic floor is cheap and reproducible but misses paraphrases; the 2% semantic sample covers those. 100% LLM auditing is the bottleneck, not deterministic audit. Grounding blocks unverified findings.

## 3. User Interface Design

An evidence console: Control Room, Live, Calls, Policies, Invariants, Scale, Reports. Invariants shows I1â€“I10 pass/fail, measured/budget, enforcement and test. Scale shows the 100k benchmark, family detection, rule volume and red-team. Live streams a call; turn-6 threat trips the breaker before the next dial. Reports show the chain, policy/engine hashes, signer and verification.

## 4. System Architecture & Technical Approach

- Formulation: C = (turns, provider, execution_id); `contentHash = SHA-256(canonical JSON)`. For rule r, F_r = detectors(r, C). Candidate q is accepted iff `canonical(q)` is a contiguous substring of one agent turn; canonical = NFKC + zero-width removal + homoglyph folding + case/punctuation folding.
- Risk: max severity weight + 0.18Â·risk lexicon + 0.05Â·long call + 0.20Â·sample; judge iff â‰¥ threshold or a high/critical finding.
- Chain: `SHA-256(seq, callId, contentHash, transcriptHash, findingsHash, auditHash, policyHash, engineConfigHash, prevHash)`; reportHash includes tail + manifest; HMAC-SHA256 signature.
- Data/runtime: canonical JSON, Zod packs, precompiled Unicode regexes, bounded queue, ledger, JSONL spool, `worker_threads`, Node 24/TypeScript/Next.js. Judge is an optional plugin; no model in the hot path.

## 5. Invariants, Concurrency & Edge Conditions

I1 exactly-once audit; I2 grounded-only findings; I3 deterministic findings hash (hybrid replay uses recorded judge output); I4 fail-closed on judge timeout/500/malformed JSON/prompt injection; I5 breaker before the next dial; I6 chain recompute, deletion detection, reviewer-status exclusion; I7 no raw PII in telemetry; I8 stream == batch on finalised prefixes; I9 explicit backpressure/spool; I10 p99 â‰¤100 ms at 4Ã— peak. Edge tests: negation/conditional negation, quoted speech, homoglyphs, zero-width, punctuation, Hinglish, third-party, opt-out pressure, prompt injection, empty/long/duplicate/out-of-order turns. Misses/FP print via `npm run redteam`.

## 6. Empirical Benchmarks & Performance Metrics

100,000 fixed-seed calls, 8â€“20 turns, one worker, deterministic judge off: 28.7 s wall, 3,490 calls/s, 25,027 turns/s, p50 0.168 ms, p95 0.439 ms, p99 0.687 ms, p99.9 1.91 ms, max 21.65 ms, 271.6 MB heap, 70,464 findings, 0 ungrounded, 0 invariant violations. Environment: Node 24.16.0, Windows 11, i5-1135G7, 8 cores, 7.7 GB. Baseline: synthetic mixed corpus; labels only for family stats. Red-team 18/20, 2 known misses, 1 known false positive. Tests: 89.

## 7. Trade-Off Analysis & Scalability Limits

- File/JSON vs Postgres/ClickHouse: the append-only log and storage interfaces are the seam.
- In-process queue vs Kafka/SQS: the bounded queue proves backpressure; production maps to a broker + DLQ.
- Deterministic recall vs semantic cost: 2% + high-risk, not 100% LLM.
- HMAC vs asymmetric: HMAC for the pilot; KMS/Ed25519 for production.
- 10Ã—: 1M/day is ~12/sec average, 140/sec at 4Ã— peak. Deterministic audit is ~3.5k calls/s/core, so one node still fits; the bottleneck becomes storage/query fan-out and judge budget. Remediate by sharding by campaign/agent, ClickHouse/Postgres, Kafka/SQS, read replicas, and a token-budgeted semantic queue.

## 8. AI Assistance Audit Log

Tools: opencode CLI (deepseek-v4.1-flash) for code/review; prior Pramaan/Bolna build as seed; optional OpenAI-compatible judge (off by default). No model required to run/test.

Incident 1: an AI-generated matcher used substring search, so "fir" matched "confirm". Diagnosis: concordance test. Fix: Unicode word-boundary regex + regression test.

Incident 2: the first design assumed an LLM judge on every call. The 100k math showed 4Ã— peak is ~14 calls/sec; with a 20 s timeout that is ~280 concurrent judge calls plus cost. Diagnosis: queue/cost model. Fix: 100% deterministic floor + 2% risk-tiered sample + grounding.

Incident 3: an AI-generated `postPauseDials` check used timestamps; a property test with `["dial","trip"]` found that a dial and a trip in the same millisecond were mis-counted. Diagnosis: ISO ms are not monotonic. Fix: sequence numbers; test in `tests/property/invariants.property.test.ts`.

A fourth suggestion (hardcoded model strings) was rejected for env-pinned configuration and an offline Null judge.
