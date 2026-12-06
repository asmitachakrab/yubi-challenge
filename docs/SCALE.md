# Scale

## The arithmetic

100,000 calls per day:

| Window | Calls/sec |
|---|---|
| 24 hours | 1.16 |
| 8 business hours | 3.47 |
| 4× peak over 8 hours | 13.9 |

At 10× (1,000,000 calls/day): 11.6/sec average, 34.7/sec over 8 hours, 139/sec at 4× peak.

The measured deterministic floor is **10,810 calls/s on one worker** (100k run, 9.3 s). The headroom
against 14/sec is roughly 772×; against 139/sec it is roughly 78×. **Deterministic auditing is not
the scaling problem.**

The scaling problem is the optional semantic judge. Auditing 100% of 100k calls/day with a model is
1.16 calls/sec average and 14/sec at peak. At 2 seconds per judge call that is ~28 concurrent calls
at peak; at a 20-second timeout it is ~280. At 1M calls/day and 4× peak, a 100% LLM path needs
~2,800 concurrent judge calls at 20 seconds. That is a queue, cost, and rate-limit problem, not a
deterministic-audit problem. Pramaan routes **2% + every high-risk call** to the judge and keeps the
deterministic floor at 100%.

## 100k benchmark

Committed artifact: `benchmarks/results/latest.json`.

| Metric | Value |
|---|---|
| Calls | 100,000 |
| Wall | 9.3 s |
| Throughput | 10,810 calls/s |
| Turns | 77,526 turns/s |
| p50 / p95 / p99 | 0.059 ms / 0.120 ms / 0.169 ms |
| p99.9 / max | 1.90 ms / 25.98 ms |
| Heap | 323.5 MB |
| Findings | 70,464 |
| Ungrounded | 0 |
| Invariant violations | 0 |
| Workers | 1 |
| Node | 24.16.0 |
| Platform | Windows 11, x64 |
| CPU | 11th Gen Intel i5-1135G7, 8 cores |
| Memory | 7.7 GB |
| Corpus | 100k fixed-seed synthetic calls, 8–20 turns, mixed compliant/violating/adversarial |

The label-based family table is in the Scale page and in `latest.json`. Labels are used only to
measure detection on the synthetic corpus, never to drive the engine.

## Cost model

Let:

- `C` = calls per day
- `s` = semantic sample rate (e.g. 0.02)
- `h` = high-risk rate routed to the judge (measured)
- `L` = average judge latency in seconds
- `T_in`, `T_out` = average input/output tokens per judge call
- `P_in`, `P_out` = provider price per token

Then:

```
judgeCallsPerDay   = C * (s + h)
judgeCallsPerSec   = judgeCallsPerDay / 86400
concurrencyNeeded  = judgeCallsPerSec * L
dailyTokenCost     = judgeCallsPerDay * (T_in * P_in + T_out * P_out)
```

At 100k/day, a 2% sample is 2,000 judge calls/day (0.023/sec). At 1M/day it is 20,000/day
(0.23/sec). A 100% LLM path is 100k or 1M calls/day — 50× more judge calls than the 2% path — before
accounting for retries and degraded responses. Plug your provider's price into the formula; the repo
does not hardcode a vendor price.

## 10× bottlenecks and remediation

| Layer | Today | 10× bottleneck | Remediation |
|---|---|---|---|
| Ingest | one Node process, bounded in-process queue | connection fan-out, head-of-line blocking | Kafka/SQS partitioned by execution id; idempotent consumers; per-tenant quotas |
| Audit compute | `worker_threads` on one host | CPU-bound deterministic scans | stateless audit workers on Kubernetes; scale by queue lag; separate deterministic and semantic worker pools |
| Semantic judge | optional plugin, no queue | provider rate limits, timeout concurrency, token cost | dedicated token-budgeted queue; per-tenant quotas; recorded-response cache; batch API where available |
| Storage | JSON/JSONL | write amplification, query fan-out | Postgres for calls/audits/findings; ClickHouse for analytics; object storage for evidence blobs |
| Evidence | per-campaign hash chain | signing/verification throughput | append-only ledger + asynchronous signing; periodic Merkle roots; retain full chain |
| Console | server-rendered from a file store | large table scans | paginated queries, materialised aggregates, read replicas |
| Privacy | hashed contact refs, redaction | PII growth in transcripts | field-level encryption, retention windows, per-tenant keys |

## Backpressure semantics

The queue is bounded. When full:

- if a durable spool is configured, the item is appended to JSONL and the caller receives explicit
  backpressure (429/503);
- otherwise the item is rejected explicitly;
- `dropped` remains 0 and `spooled` increments.

The v1 API returns the receipt. A production broker should preserve the same contract: accepted,
duplicate, conflict, or backpressured; never a silent drop.

## Memory

The 100k run holds the generated calls and audits in memory for the family analysis (271 MB heap).
A production audit streams envelopes from the broker and writes findings to the store; it does not
retain every audit in memory. The CLI `audit` command reads JSONL and can process a file larger than
memory if the output is streamed to disk (the current implementation keeps the output array; the
production path would use a bounded write buffer).

## Reproducibility

- Node 24.16.0 (`.nvmrc`, Docker base pinned by digest).
- `npm ci` with a committed lockfile; no caret ranges in `package.json`.
- Fixed-seed generator (`--seed`).
- Deterministic judge disabled for the benchmark.
- The benchmark artifact records environment, policy hash, calls, workers, and invariant results.

The exact numbers depend on hardware; the committed artifact is the reproducible baseline from the
reference environment. Re-run `npm run bench -- --calls 100000` to reproduce on another machine.
