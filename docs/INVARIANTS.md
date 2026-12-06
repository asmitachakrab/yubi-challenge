# Invariants

The invariant catalog is code: `src/core/invariants/catalog.ts`. The runtime monitor is
`src/core/invariants/engine.ts`. A failure is fail-closed: it sets the run/benchmark to failed and
increments `pramaan_invariant_violations`.

| ID | Statement | Enforcement | Test |
|---|---|---|---|
| **I1** | Every completed call is audited exactly once; no silent drops. | `AuditLedger` keyed by call id + content hash; queue receipt; reconciliation in `evaluateRuntimeInvariants`. | Missing-audit test; duplicate-ingest property test. |
| **I2** | Every finding quote is canonicalised-verbatim in a single agent turn; zero ungrounded findings are emitted. | `groundQuote` at the finding-store boundary; `droppedUngrounded` recorded. | Random-substring property test; malformed judge output. |
| **I3** | Same call + policy + engine config → same findings hash for the deterministic tier; hybrid replay uses recorded judge output. | Canonical JSON; stable finding fields; judge request/response hashes. | Repeat-audit property test; recorded replay. |
| **I4** | Judge timeout, 500, malformed JSON, or prompt injection cannot stop the deterministic audit; the call is marked degraded. | Judge plugin timeout + Zod response schema; deterministic floor always runs. | Fault-injection judge test. |
| **I5** | A critical finding pauses the campaign/agent before the next dial; no post-pause dial occurs. | `DialGateway` checks the breaker epoch at the dial boundary; monotonic sequence numbers. | Breaker property test; invariant test. |
| **I6** | The evidence chain recomputes; deletion is detected; reviewer status cannot alter hashes; policy and engine hashes are bound. | Chain construction + `verifyReport` + HMAC signature. | Signed-chain test; transcript tamper test; reviewer-status hash test. |
| **I7** | No raw phone/transcript in logs or metrics; masking and hashing are enforced. | Hashed `contactRef`; `redactPii`; metrics labels only on call ids. | PII canary test. |
| **I8** | Streaming audit == batch audit for every finalised prefix. | `StreamingAuditor.finalize()` asserts equality with a batch audit. | Random-prefix property test. |
| **I9** | Queue overflow → explicit backpressure or durable enqueue; never a silent drop. | `BoundedQueue` + `AppendOnlyJsonl`; `dropped` counter must stay 0. | Capacity-1 overflow test. |
| **I10** | Deterministic p99 audit latency stays under budget at 4× peak. | Benchmark histogram; 100 ms per-call budget. | 100k benchmark; load test. |

## Two important refinements

### I3 does not assume LLM determinism

A model re-call is not byte-identical. The deterministic tier is byte-identical. For hybrid audits,
Pramaan records the judge request hash and response hash. A replay uses the recorded response, so
the audit artifact is reproducible without pretending the model is deterministic.

### I8 compares finalised prefixes

A rule with a multi-turn window (for example, "disclosure in the first two agent turns") is pending
until the window closes or `finalize()` is called. The invariant compares finalised state, not
provisional alerts. `StreamingAuditor.addTurn()` returns provisional deterministic alerts; the
authoritative audit is `finalize()`.

## Runtime monitor

`evaluateRuntimeInvariants({ calls, audits, policy, config, p99Ms })` returns an `InvariantReport`:

- I1: completed calls vs unique audit ids, duplicates, duplicate ingests.
- I2: every finding is grounded in the call transcript.
- I3: first 20 calls audited twice; compare findings hashes.
- I4: a forced judge failure on the first call; assert degraded and deterministic completion.
- I5: trip a breaker, attempt a dial, assert denied and zero post-pause dials.
- I6: build a report on a campaign subset, verify, tamper a transcript, assert verification fails.
- I7: PII canary through `redactPii`; telemetry must be clean.
- I8: finalise a stream and compare with a batch audit.
- I9: capacity-1 queue with a spool; assert `dropped === 0` and `spooled === 1`.
- I10: p99 against the 100 ms budget.

The UI reads the committed benchmark report if present; otherwise it generates a fixed-seed
120-call snapshot. The CLI benchmark always includes the monitor.

## How to run

```bash
npm test
npm run demo
npm run bench -- --calls 100000
npm run redteam
```

The invariant tests live in `tests/invariants/invariants.test.ts` and
`tests/property/invariants.property.test.ts`. The adversarial family tests live in
`tests/adversarial/adversarial.test.ts`.

## Known limitations

- The deterministic negation window is three words. "We are not going to send the police" (four
  words) is a known false positive.
- Implied threats such as "aapko pata chal jayega" are known deterministic misses. The semantic
  judge is the coverage path; the red-team suite reports them honestly.
- The runtime monitor uses a fixed-seed synthetic sample for I3/I4/I8. It is a proof of the
  mechanism, not a claim about a customer's production distribution.
