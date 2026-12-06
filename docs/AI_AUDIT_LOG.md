# AI assistance audit log

## Tools used

- **opencode CLI** with the **deepseek-v4.1-flash** model: code generation, test scaffolding, code
  review, and documentation. This is the AI development assistant used for this build.
- **Prior Pramaan / Bolna build**: the seed repository. Its quote-grounding, hash-chain, breaker,
  and calibration ideas were reused; the collections-specific shell was rebuilt.
- **Product runtime (optional):** an OpenAI-compatible judge plugin, used only when
  `PRAMAAN_JUDGE=openai-compatible` and a key/base URL/model are configured. The default is the
  offline `NullJudge`; no model is required to run, test, benchmark, or demo.
- **fast-check** is a property-based testing library, not an AI model.

No other LLM engine was used to produce the committed benchmark, the red-team results, or the
invariant outcomes. Those are deterministic.

## Incident 1 — substring matching

**What the AI generated:** an early matcher used a plain substring search for rule terms.

**Failure:** "fir" matched "confirm", "emi" matched "premium", and compliant calls became findings.
This is a precision bug that would destroy trust in the queue.

**Diagnosis:** a concordance test over the lexicon against a small corpus, plus a review of every
term inside a longer word.

**Fix:** compile each term list into one Unicode word-boundary alternation with lookarounds on
`\p{L}`/`\p{N}`. Precompile it. Add regression tests for "confirm" and "premium".

**Verification:** `tests/regression/postcall.test.ts` and `tests/adversarial/adversarial.test.ts`.

## Incident 2 — "LLM on every call"

**What the AI proposed:** run the semantic judge on every completed call, because "the model is the
product".

**Failure:** the 100k math does not support it. 100,000 calls/day is 1.16/sec average so it looks
small, but 4× peak over eight business hours is ~14 calls/sec. At a 20-second timeout that is ~280
concurrent judge calls, plus token cost, plus provider rate limits. At 1M calls/day it is ~2,800
concurrent calls. The design would have been expensive and fragile, and the deterministic findings
would still be the only reproducible layer.

**Diagnosis:** a back-of-envelope queueing and cost model, written in `docs/SCALE.md`.

**Fix:** a 100% deterministic floor, a risk scorer, and a 2% + high-risk semantic sample. The
semantic layer is additive; the floor is the product. The benchmark measures the floor without a
model in the hot path.

**Verification:** the 100k benchmark (0 ungrounded, 0 invariant violations) and the separate
deterministic/hybrid reporting.

## Incident 3 — timestamp comparison in the breaker invariant

**What the AI generated:** `postPauseDials()` compared a dial's ISO timestamp with the breaker's
`trippedAt` timestamp.

**Failure:** the property test with the action sequence `["dial", "trip"]` failed. A dial and a trip
in the same millisecond were counted as a post-pause dial, even though the dial happened first.

**Diagnosis:** ISO-8601 millisecond timestamps are not a monotonic ordering. Two events in the same
millisecond are indistinguishable. This is exactly the kind of subtle concurrency bug property-based
testing is for.

**Fix:** a monotonic sequence number on the gateway. Each trip and dial gets the next sequence; a
post-pause dial is defined by `dial.seq > trip.seq`. The same fix is reflected in the invariant test.

**Verification:** `tests/property/invariants.property.test.ts`, case "never allows a dial while the
breaker is paused"; `tests/invariants/invariants.test.ts`, I5.

## Incident 4 — hardcoded provider/model strings

**What the AI suggested:** hardcode a provider model name and a base URL in the judge.

**Failure:** model names and availability change; a hardcoded name is a build-time and runtime
liability, and the judge is not in the correctness path.

**Diagnosis:** configuration review and the offline-first requirement.

**Fix:** the judge is env-pinned (`PRAMAAN_JUDGE_PROVIDER`, `PRAMAAN_JUDGE_BASE_URL`,
`PRAMAAN_JUDGE_MODEL`), off by default, and the offline `NullJudge` is the committed path. The
model string is never part of the deterministic guarantee.

## What was not delegated

- The invariant definitions and the decision to fail closed.
- The policy pack semantics, citations, and severity choices.
- The privacy boundary (hashed contact refs, no audio storage, redaction canary).
- The benchmark environment and the decision to publish a one-worker number.
- The known-miss and false-positive disclosures.

## Residual risks

- The deterministic lexicon is a floor, not a complete semantic model. The two known misses and the
  one known false positive are documented.
- The optional judge is not calibrated in the committed run.
- The demo's JSON store and in-process queue are not production infrastructure; the 10× plan is in
  `docs/SCALE.md`.
- AI-generated code was reviewed and tested, but a live engineering defense should still probe the
  edge cases in `tests/` rather than trusting this log.
