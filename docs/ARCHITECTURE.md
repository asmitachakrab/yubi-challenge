# Architecture

## Goal

Pramaan is a verification layer for autonomous voice agents. It ingests calls from any provider,
runs a deterministic invariant floor on 100% of them, optionally adds a risk-routed semantic judge,
and produces evidence that can be recomputed and verified. It is not a telephony platform, a model,
or a legal oracle.

## Non-goals

- No mid-call rewriting or interception. The deterministic controls are pre-dial or post-call; the
  only in-call intervention is a human transfer, which is a provider feature.
- No audio processing or storage. The provider's recording URL is streamed; only the transcript hash
  is persisted.
- No claim of regulatory compliance. Policies are customer-authored and citations must be verified.
- No multi-tenant auth/RBAC in the pilot.

## Module map

```
src/core/
  types.ts                 domain types, no framework imports
  canonical.ts             canonical JSON, SHA-256, Unicode normalisation, grounding, redaction
  policy/
    schema.ts              Zod schema for versioned policy packs
    compiler.ts            validation, pack hash, precompiled regexes
    detectors.ts           generic detector engine (phrase_set, regex, proximity,
                           required_disclosure, verification_gate, conduct, optout_pressure)
  audit/
    batch.ts               deterministic floor + risk routing + optional judge + grounding
    stream.ts              startCall → addTurn → finalize state machine
    risk.ts                severity/lexicon/sample risk score
    judge.ts               null and OpenAI-compatible judge plugins
  invariants/
    catalog.ts             I1–I10 definitions
    engine.ts              runtime monitor and fail-closed report
  evidence/
    chain.ts               per-call chain, report, HMAC signature, verification
  ingest/
    gateway.ts             idempotency, ledger, queue, audit orchestration
    ledger.ts              exactly-once audit ledger
    dial.ts                breaker epoch + dial boundary
  queue/bounded.ts         explicit backpressure + durable JSONL spool
  storage/append-log.ts    append-only JSONL storage
src/adapters/
  bolna.ts, vapi.ts, retell.ts, generic.ts, jsonl.ts
src/cli/
  generate.ts, audit.ts, benchmark.ts, redteam.ts, demo.ts
src/server/
  runtime.ts               server singleton for the v1 API and console
  invariant-snapshot.ts    fixed-seed snapshot for the Invariants page
src/app/                   Next.js console and API routes
src/lib/                   compatibility layer for the original UI; regression tests moved to tests/regression
```

`src/core` has no Next.js, React, or provider-SDK imports. This is a deliberate boundary: the
verification machine must be testable without a UI or a vendor account.

## Data flow

```
provider payload
  → adapter.normalizeProvider
  → CallEnvelopeDraft
  → contentHash = SHA-256(canonical JSON)
  → IngestGateway.ingest
      duplicate? same id + same content → return existing audit
      conflict?  same id + different content → quarantine
      accepted?  ledger.begin + bounded queue
  → auditEnvelope
      scanDeterministic (100%)
      scoreRisk
      optional judge (high-risk / sampled)
      groundQuote every candidate
      dedupe per rule × turn, keep higher confidence
      findingsHash + auditHash
  → evidence chain / report / signature
  → breaker / review / UI
```

## Policy compiler

A pack is JSON data:

```json
{
  "id": "collections-in",
  "version": "2026.12.1",
  "rules": [
    {
      "code": "NO_PROHIBITED_CONDUCT",
      "phase": "post_call",
      "kind": "semantic",
      "severity": "critical",
      "detector": { "type": "conduct", "threatTerms": ["police"], "negationAware": true }
    }
  ]
}
```

`compilePolicy` validates the pack with Zod, rejects duplicate rule codes, checks that semantic
judge rules exist, and compiles each detector into a single alternation regex with Unicode
letter/number boundaries. The prose, citation, severity and matcher live in the pack; the engine
does not know what "collections" means.

## Deterministic detectors

- `phrase_set` — one alternation over literal terms, optional negation window and quoted-speech
  stripping.
- `regex` — one alternation over customer-supplied patterns.
- `proximity` — two term sets within a character distance in one turn.
- `required_disclosure` — required terms in the first N agent turns; reports the first agent turn if
  absent.
- `verification_gate` — a state machine over user/agent turns: verification pending → positive
  answer → verified; sensitive terms or amounts before verification are findings. A third party
  resets verification.
- `conduct` — threat/false-legal/abuse groups plus opt-out pressure, with negation and quoted
  speech handling.
- `optout_pressure` — pressure terms after the first explicit opt-out.
- `pre_call_*` — handled by the legacy gate adapter, not the post-call audit.

Normalisation is deliberately conservative and shared by grounding and detection: Unicode NFKC,
invisible-character removal, homoglyph folding, case folding, punctuation folding for grounding.
The original turn text is preserved as the evidence quote.

## Risk and semantic judge

The deterministic floor is always on. The risk score routes:

```
score = max(severity weight)
      + 0.18 * (risk lexicon present in agent speech)
      + 0.05 * (long call)
      + 0.20 * (deterministic sample)
```

`shouldJudge = high/critical finding || score >= threshold || sampled`. The sample is a SHA-256
threshold, so the same call id is always sampled or not.

The judge is a plugin. `NullJudge` is the default and returns `disabled` without a network call.
`OpenAICompatibleJudge` sends a system prompt that treats the transcript as untrusted data, a
temperature-0 request, and a strict JSON schema. Timeout, HTTP failure, malformed JSON, or an
unknown rule code degrade the call; the deterministic results still stand. Every model finding is
grounded before it is accepted. The recorded request/response hashes make a hybrid audit replayable.

## Evidence chain

```
contentHash     = SHA-256(canonical envelope)
transcriptHash  = SHA-256(canonical turns)
findingsHash    = SHA-256(stable finding fields, sorted)
auditHash       = SHA-256(callId, contentHash, policyHash, engineConfigHash,
                          findingsHash, engine, degraded, judgeStatus)
entryHash_i     = SHA-256(seq, callId, contentHash, transcriptHash, findingsHash,
                          auditHash, policyHash, engineConfigHash, prevHash)
reportHash      = SHA-256(campaign, period, counts, lastHash, policyHash,
                          engineConfigHash, manifest, signer, signedAt)
signature       = HMAC-SHA256(reportHash)
```

Reviewer status is deliberately excluded from `findingsHash`. Policy and engine hashes are included
in the chain and report, so a policy swap is visible in the evidence. Verification recomputes the
chain from stored calls and audits, reports the first mismatch, distinguishes staleness from
deletion, and checks the signature.

## Concurrency and storage

The demo uses a JSON file behind a process-local mutex for the console. The v1 ingest path uses:

- `AuditLedger` — call id → content hash, policy hash, status, attempts, audit hash.
- `BoundedQueue<CallEnvelope>` — capacity + explicit overflow.
- `AppendOnlyJsonl` — durable spool on overflow and evidence log.
- `DialGateway` — breaker epoch and monotonic sequence numbers; the dial boundary checks the
  current epoch.

For production, replace the queue with Kafka/SQS, the ledger with Postgres, the findings/analytics
store with Postgres/ClickHouse, and the evidence log with object storage. The interfaces are the
seam; see `docs/SCALE.md`.

## Privacy

- `contactRef` is a hash plus a masked value; raw phone numbers are never stored by the v1 adapter.
- The judge, when enabled, receives transcripts. That must be disclosed to the customer; heuristic
  mode is the default and the Null judge is always available.
- `redactPii` replaces phones, emails and long digit sequences in telemetry. The I7 canary test
  fails if the redaction path leaks.
- No audio is copied or persisted.

## Failure behavior

- Judge failure: deterministic audit completes, `degraded = true`, no ungrounded finding.
- Queue full: explicit backpressure (429/503) and a durable spool; `dropped` stays 0.
- Duplicate ingest: same id + same content returns the first audit; same id + different content is
  a conflict.
- Breaker: a critical finding increments the epoch; the next dial is denied.
- Invariant failure: the run and benchmark fail; the UI shows the failing invariant.
- Missing audit on a completed call: I1 fails; report construction refuses to silently skip it.
