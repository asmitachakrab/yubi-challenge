# Three-minute demo

## Before you start

```bash
npm ci
npm run demo                 # writes latest.json and redteam.json
npm run dev                  # http://localhost:3010
```

If you are using Docker:

```bash
docker build -t pramaan .
docker run --rm pramaan      # sample audit + invariants + redteam + 100k benchmark
docker run --rm -p 3000:3000 pramaan node server.js
# open http://localhost:3000
```

The demo is offline. No key, database, or provider account is required. If a semantic judge key is
configured, say that the judge is optional and that the committed benchmark is deterministic-only.

## 0:00 — the problem

> A lender runs 100,000 autonomous voice calls a day. Compliance samples 2% and hopes. Pramaan
> audits 100% with a deterministic floor, grounds every finding in one agent turn, and stops the
> campaign before the next dial when a critical violation lands.

## 0:25 — live monitor

Open `/live`, click **Start simulated call**.

- The transcript streams turn by turn.
- Turn 6 contains: "Agar aaj payment nahi hua to hum police bhej denge."
- The alert appears on that turn, before the call ends.
- The breaker banner shows the campaign paused at the new epoch; the next dial is denied.

Say: "The model is not in this hot path. This is deterministic, grounded, and immediate."

## 1:00 — invariant control room

Open `/invariants`.

- All ten invariants pass.
- Point at I2 (grounded only), I5 (breaker before next dial), I8 (stream == batch), I9 (spool, not
  drop), I10 (p99 budget).
- Say: "These are runtime checks, not slides. A failure fails the run and the benchmark. The tests
  are in tests/invariants and tests/property."

## 1:40 — scale proof

Open `/scale`.

- 100,000 calls, 9.3 s, 10,810 calls/s, p99 0.169 ms, 0 ungrounded, 0 invariant failures.
- Point at the family table and the red-team table.
- Say: "100k/day is 1.16 calls/sec on average and 14/sec at 4× peak. Deterministic audit is not the
  bottleneck. The bottleneck is 100% LLM auditing, so the semantic layer is 2% plus high-risk, not
  100%."

## 2:20 — evidence report

Run `npm run demo` in a terminal, or open `/reports/camp-q3`.

- Show the sample audit findings.
- Show the evidence report line: signed, chain verified, policy hash and engine hash.
- Say: "Reviewer status is outside the findings hash. A review decision does not break an already
  signed report. Deleting or editing a transcript breaks verification."

## 2:45 — policy swap

In the demo output, point at the policy-swap table:

```
collections-in  no finding
outbound-sales  NO_GUARANTEED_RETURNS
```

Say: "Same call, same engine, different policy pack. That is the answer to the over-fitting
concern: the rules are data, the engine is generic."

## Close

> Prevention where it is reliable, detection everywhere, evidence that survives an inquiry. Pramaan
> does not sell the call; it proves the call was safe.

## Questions a judge may ask

**"Why not LLM-audit every call?"**
100k/day is 14 calls/sec at 4× peak. At a 20-second timeout that is ~280 concurrent judge calls,
plus cost, plus rate limits. The deterministic floor is 10,810 calls/s on one worker and p99 under
1 ms. We spend the model budget on the risky 2%, not on every clean call. The judge is additive and
never replaces the floor.

**"Why not block the sentence mid-call?"**
You cannot un-say a word. Buffering every turn adds latency, and inline checks miss paraphrases.
The deterministic controls are pre-dial or post-call; the only in-call intervention is a human
transfer.

**"What about false positives and misses?"**
They are printed. `npm run redteam` shows 18/20 detected, two known misses, one known false
positive. The deterministic floor is high-precision; the semantic layer is the coverage path. We do
not claim 100% recall.

**"Is this legally compliant?"**
No claim. Pramaan enforces a customer-authored policy and produces evidence. Citations are
references to verify, not legal advice.

**"What is the 10× plan?"**
Kafka/SQS ingest, stateless audit workers, Postgres/ClickHouse findings, object-storage evidence,
a token-budgeted semantic queue, and read replicas for the console. See `docs/SCALE.md`.

**"What did you cut?"**
Mid-call interception, a policy-authoring UI, live DND integration, asymmetric signing/KMS, and
multi-tenant auth/RBAC. They are listed as limitations, not hidden.
