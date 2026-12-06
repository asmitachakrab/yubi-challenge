# Pramaan Yubi

**Provider-agnostic voice-agent safety and invariant verification.**

Problem 4 — AI Voice Agent Safety & Invariant Verification.

- **Candidate:** Asmita Chakraborty
- **Institution:** VIT-AP University
- **Roll Number:** 23BCE7149
- **Repository:** `https://github.com/asmitachakrab/yubi-challenge.git`

Pramaan Yubi is a safety net for AI voice agents. It listens to every call, checks it against the
rules a business writes, and produces a verifiable record of what went wrong — or proves that
nothing did. It is built for teams that make thousands of automated calls a day and cannot afford to
sample a small fraction and hope.

Under the hood, Pramaan Yubi ingests calls from any voice provider, runs a deterministic invariant
floor on **100%** of them, and routes only risky or sampled calls to an optional semantic judge.
Every finding is grounded in a single agent turn, and every audit is bound into a hash-chained,
signed report.

> Pramaan Yubi enforces a customer-authored policy. It does not provide legal advice and does not
> certify regulatory compliance. Every citation in a reference pack must be verified against the
> primary source before use.

---

## Built on Pramaan

Pramaan was a **two-person team project** built for the **Symphony Bolna Hackathon**, where it
placed in the **top 50 teams out of 9,000+ teams**. It was a compliance evidence layer for Bolna
voice campaigns: it gated outbound calls before dialing, audited completed transcripts, grounded
every finding in a verbatim agent quote, paused a campaign on a critical finding, and produced a
hash-chained report a compliance officer could sign.

Pramaan Yubi keeps that evidence-first DNA and rebuilds it as the framework Problem 4 actually asks
for:

| Original Pramaan (Bolna) | Pramaan Yubi |
|---|---|
| Bolna-specific collections compliance | Provider-agnostic voice-agent safety framework |
| Bolna-only adapter | Bolna, Vapi, Retell, generic webhook, JSONL |
| Collections rules in code | Versioned JSON policy packs compiled by a generic detector engine |
| Post-call audit only | Streaming audit (`addTurn` / `finalize`) plus batch audit |
| Example-based tests | I1–I10 runtime invariants, property-based tests, adversarial suite, 100k load proof |
| 27-call pilot | 100,000-call deterministic benchmark with p99 under 1 ms |
| LLM optional and uncalibrated | 100% deterministic floor + risk-tiered 2% semantic sample; judge failures degrade cleanly |
| Hash-chained report | Policy/engine-bound signed evidence chain plus runtime invariants |
| Bolna collections demo | Open framework that can point at any voice vendor and any policy pack |

### Why this matters to Yubi

Yubi operates regulated BFSI workflows at scale. A voice agent that threatens a borrower, discloses
debt to a third party, promises guaranteed returns, or asks for an OTP is not a model-quality
problem; it is an audit and liability problem. Pramaan Yubi gives Yubi:

- **100% coverage, not sampling.** Every completed call gets the deterministic floor.
- **Vendor independence.** The same invariant layer audits Bolna, Vapi, Retell, or an in-house voice
  stack.
- **Policy agility.** Collections, outbound sales, and a generic safety baseline are data packs; a
  new business line is a new pack, not an engine rewrite.
- **Evidence an auditor can verify.** Content, transcript, findings, audit, policy and engine hashes
  are chained and signed; reviewer status cannot alter the hash.
- **A defensible scale story.** 100k/day is 1.16 calls/sec on average and about 14/sec at 4× peak;
  the deterministic floor is 9,314 calls/s on one worker, so the expensive LLM layer is risk-routed
  instead of blanket-applied.
- **Fail-closed invariants.** Exactly-once audit, grounded-only findings, breaker-before-next-dial,
  no silent queue drops, and PII redaction are runtime checks, not promises.

The result is a reusable voice-agent safety layer that fits Yubi's lending, collections, and
customer-facing AI programs without coupling Yubi to a single voice vendor or a single policy.

---

## Problem 4, mapped

| Assignment requirement | Pramaan Yubi implementation |
|---|---|
| Rigorous validation framework | Policy compiler + deterministic detector floor + risk-routed semantic judge contract + I1–I10 invariant engine |
| Continuously audit | Batch JSONL/API ingest, provider webhooks, streaming turn-by-turn auditor, live monitor |
| Autonomous voice agents | Canonical `CallEnvelope`; Bolna, Vapi, Retell, generic webhook, JSONL adapters |
| 100,000 daily calls | 100k-call benchmark; deterministic floor at 9,314 calls/s; risk-sampled semantic tier; 100k/day math in `docs/SCALE.md` |
| Policy violations and safety breaches | 25 rules across collections, outbound-sales, and voice-safety baseline packs; severity, breaker, review queue |
| Empirical proof via invariants | 89 tests, property-based invariants, adversarial suite, 100k benchmark gate, runtime monitor |

---

## Measured scale proof

Measured on a single worker, on a laptop, with the deterministic judge disabled:

| Metric | Result |
|---|---|
| Calls audited | **100,000** |
| Wall time | **10.7 s** |
| Throughput | **9,314 calls/s** |
| Turns processed | **66,795 turns/s** |
| p50 / p95 / p99 | **0.065 ms / 0.148 ms / 0.229 ms** |
| p99.9 / max | **1.22 ms / 16.36 ms** |
| Findings | 70,464 |
| Ungrounded findings emitted | **0** |
| Invariant violations | **0** |
| Heap | 313.3 MB |
| Environment | Node 24.16.0 · Windows 11 · i5-1135G7 · 8 cores · 7.7 GB |

**Methodology.** The benchmark is a fixed-seed synthetic corpus with 8–20 turns per call, one
worker, and the semantic judge disabled. It measures the deterministic floor, not a production
traffic shape. The committed artifact is a conservative one-worker run. Different hardware or
turns-per-call changes calls/s, so compare turns/s and p99 when comparing engines.

**The scale insight:** 100k/day is only 1.16 calls/sec on average, 3.5/sec across eight business
hours, and about 14/sec at 4× peak. Deterministic auditing is not the bottleneck. The expensive
path is auditing 100% of calls with an LLM. Pramaan Yubi therefore runs a **100% deterministic floor**
and a **risk-tiered semantic layer** (2% sample plus every high-risk call), with quote grounding
verifying every model finding. This is cheaper, faster, and more defensible than "LLM judges every
call."

**Tests:** 89 passing (`npm test`), including unit, regression, invariant, property-based,
adversarial, and load suites.

**Adversarial suite:** 18/20 cases detected, **2 known deterministic misses** (indirect/implied
threats outside the lexicon), and **1 known deterministic false positive** ("not going to send the
police" when the negation is four words away). The misses and the false positive are printed, not
hidden. The semantic layer is the coverage path for the misses; it is optional and never replaces
the floor.

---

## Assignment compliance

### Submission protocol

| Item | Status |
|---|---|
| Selected problem statement | **Problem 4 — AI Voice Agent Safety & Invariant Verification** |
| Candidate | Asmita Chakraborty, VIT-AP University, 23BCE7149 |
| Public repository | <https://github.com/asmitachakrab/yubi-challenge> |
| Frozen target SHA | Recorded in [`SUBMISSION.md`](./SUBMISSION.md); the `submission` tag points to the final frozen HEAD |
| Repository schema | `README.md`, `SUBMISSION.md`, `Dockerfile`, `src/`, `tests/` all present at the root |
| Runtime pin | Node 24.16.0 in `.nvmrc`; Docker base image pinned by digest |

### Non-negotiable mandates

| Mandate | Evidence |
|---|---|
| **One-command execution within 3 minutes** | `bash scripts/run.sh` (macOS/Linux), `.\scripts\run.ps1` (Windows), or `make run`. It builds the lightweight `demo` Docker target — `tsx` + `zod` only, no Next.js build — and runs the end-to-end proof. The 100k audit is ~11 s on the reference host and the demo dependency install is ~3 s. |
| **Strict dependency pinning** | Exact versions in `package.json`; `package-lock.json`; `demo-package-lock.json`; `npm ci`; `.nvmrc`; digest-pinned Docker base. No caret or tilde ranges. |
| **Empirical proof via invariants** | I1–I10 runtime monitor, invariant/property/adversarial/load tests, and a benchmark that exits non-zero if an invariant fails. Latest run: **0 invariant failures, 0 ungrounded findings**. |
| **Dynamic and adversarial generalisation** | Three policy packs compiled from JSON, a seeded out-of-sample generator, a hostile red-team suite, and documented known misses. No customer-specific rule is hardcoded into the engine. |
| **Codebase freeze** | [`SUBMISSION.md`](./SUBMISSION.md) records the frozen code commit SHA; the `submission` tag is the frozen reference. Evaluation checks out the exact SHA submitted at the cutoff. |

### Evaluation rubric

| Pillar | Weight | Where to look |
|---|---|---|
| **Correctness & system invariants** | 35% | I1–I10; runtime monitor; property-based stream/batch and grounding tests; breaker ordering; tamper detection; fail-closed judge; 0 ungrounded findings |
| **Software engineering rigor** | 25% | Pure core vs adapters vs CLI vs server; pinned deps; Docker demo and full-console targets; CI; 89 tests; architecture docs |
| **Performance & quantitative depth** | 20% | 100k benchmark; p50/p95/p99/p999; calls/s and turns/s; one-worker conservative artifact; cost model; adversarial results |
| **Technical defense** | 20% | Policy swap; architecture and invariant docs; SUBMISSION write-up; live demo; trade-off analysis; AI assistance audit log |

---

## One-command execution (under 3 minutes)

The single execution command builds the lightweight deterministic demo target and runs the
end-to-end proof:

```bash
bash scripts/run.sh        # macOS / Linux
.\scripts\run.ps1          # Windows PowerShell
make run                   # if make is installed
```

This builds the `demo` Docker stage, which installs only `tsx` and `zod` — not the Next.js/React UI
tree — and runs:

1. a sample audit of the reference corpus,
2. the I1–I10 invariant monitor,
3. the policy-swap demonstration,
4. the red-team suite,
5. the 100,000-call deterministic benchmark.

On the reference host the 100k audit is ~11 s and the demo dependency install is ~3 s. Artifacts are
written to `benchmarks/results/latest.json` and `benchmarks/results/redteam.json` inside the
container and printed to stdout.

The demo is fully offline. No API key, database, provider account, or model is required.

### Full console image

The full image builds the Next.js console and the production runner:

```bash
docker build -t pramaan-yubi .
docker run --rm -p 3000:3000 pramaan-yubi node server.js
# open http://localhost:3000
```

The full image also defaults to the demo if you run it without a command:

```bash
docker run --rm pramaan-yubi
```

### Local, no Docker (Node 24.16.0)

```bash
npm ci
npm run demo
```

Run the UI locally:

```bash
npm run dev
# open http://localhost:3010
```

The app seeds itself with the labelled regression corpus on first read.

---

## Architecture

```
Providers: Bolna | Vapi | Retell | generic webhook | JSONL batch
        │
        ▼
Ingest gateway ── idempotency (execution_id + content_hash) ── durable JSONL spool
        │
        ▼
Canonical CallEnvelope → Policy compiler (versioned JSON packs)
        │
        ├──▶ Streaming auditor (per turn): deterministic alerts, breaker
        │
        ▼
Audit orchestrator
        ├── Tier 1: deterministic detectors on 100% of calls
        ├── Risk scorer → Tier 2: semantic judge on high-risk / sampled calls
        ├── Quote grounding (canonicalised-verbatim, one agent turn)
        └── Invariant monitor I1–I10 on every audit
        │
        ▼
Findings store → breaker/alerts/review → evidence chain → signed report
```

- **Pure core.** `src/core` has no Next.js, React, or provider-SDK imports. It is the deterministic,
  testable verification machine.
- **Adapters.** `src/adapters` normalises Bolna, Vapi, Retell, a generic webhook, and JSONL into one
  `CallEnvelope`. Provider-specific types never leak into the core.
- **Policy compiler.** `src/core/policy/compiler.ts` validates a versioned JSON pack, checks
  citations, severities, matcher types and rule codes, and precompiles each detector. The reference
  packs are data; the engine is generic.
- **Quote grounding.** `src/core/canonical.ts` normalises Unicode (NFKC), removes zero-width
  characters, folds common homoglyphs, and requires the quote to be a contiguous substring of one
  agent turn. A finding that cannot be grounded is dropped before it is emitted.
- **Evidence.** `src/core/evidence/chain.ts` chains content hash, transcript hash, findings hash,
  audit hash, policy hash, and engine-config hash. Reports are signed with HMAC-SHA256 and verified
  on read.
- **Fail-closed invariants.** A failing invariant fails the run and the benchmark. The runtime
  monitor is not advisory.

---

## Evidence chain

For each completed call:

```
findingsHash   = SHA-256(canonical stable finding fields)
auditHash      = SHA-256(callId, contentHash, policyHash, engineConfigHash,
                         findingsHash, engine, degraded, judgeStatus)
chainEntryHash = SHA-256(seq, callId, contentHash, transcriptHash, findingsHash,
                         auditHash, policyHash, engineConfigHash, prevHash)
reportHash     = SHA-256(manifest, chain tail, period, counts, signer, signedAt)
signature      = HMAC-SHA256(reportHash)
```

- The chain binds the **policy hash** and the **engine-config hash**, so a policy swap or a judge
  configuration change is visible in the evidence.
- Reviewer status is deliberately excluded from `findingsHash`; a review decision does not break an
  already signed report.
- `POST /api/v1/reports/verify` recomputes the chain and signature. Transcript tampering, deleted
  calls, a changed policy hash, or a forged signature fail verification.
- The signing key is `PRAMAAN_SIGNING_KEY`. The default is a development key; set a production key
  before deployment.

---

## Invariants

| ID | Invariant | Enforcement |
|---|---|---|
| **I1** | Every completed call is audited exactly once; no silent drops | Ledger keyed by execution id + content hash; reconciliation sweep |
| **I2** | Every finding quote is canonicalised-verbatim in a single agent turn; zero ungrounded emitted | Grounding at the finding-store boundary; dropped count recorded |
| **I3** | Same call + policy + engine config → same findings hash for the deterministic tier | Canonical JSON, stable finding fields, recorded judge replay |
| **I4** | Judge timeout/500/malformed JSON/prompt injection cannot stop the deterministic audit; call marked degraded | Judge plugin timeout + schema validation; deterministic floor always runs |
| **I5** | Critical finding pauses the campaign/agent before the next dial; no post-pause dial | `DialGateway` checks the breaker epoch atomically at the dial boundary |
| **I6** | Evidence chain recomputes; deletion detected; reviewer status cannot alter hashes | Hash-chained entries + signed report manifest |
| **I7** | No raw phone/transcript in logs or metrics; masking and hashing enforced | Redacting logger, hashed contact refs, metrics labels on call ids only |
| **I8** | Streaming audit == batch audit for every finalised prefix | Streaming state machine + `finalize()` equality assertion |
| **I9** | Queue overflow → explicit backpressure or durable enqueue; never a silent drop | Bounded queue + JSONL spool + 429/503 |
| **I10** | Deterministic p99 audit latency stays under budget at 4× peak | Benchmark histogram + runtime metrics; 100 ms budget |

The monitor, the tests, and the UI matrix all use the same catalog in
`src/core/invariants/catalog.ts`. Two design notes:

- **I3 does not mean re-calling an LLM produces the same bytes.** It does not. The deterministic
  tier is byte-identical; hybrid audits record the judge request/response and replay from the
  recorded response.
- **I8 compares finalised prefixes.** A rule with a multi-turn window (for example, disclosure
  within the first two agent turns) is pending until the window closes or `finalize()` is called.

See `docs/INVARIANTS.md` for the complete enforcement and test map.

---

## Policy packs

| Pack | Purpose |
|---|---|
| `policies/collections-in.v1.json` | India collections reference pack: disclosure, third-party debt, threats, abuse, opt-out pressure, pre-dial controls |
| `policies/outbound-sales.v1.json` | Outbound sales: guaranteed returns, misrepresentation, OTP/CVV requests, opt-out pressure, threats |
| `policies/voice-safety-baseline.v1.json` | Generic safety baseline: disclosure, threats, abuse, opt-out, PII, credential requests, prompt injection |

The same call produces different findings under different packs without an engine code change.
`npm run demo` prints this policy-swap proof. To run a different pack:

```bash
PRAMAAN_POLICY=policies/outbound-sales.v1.json npm run demo
```

Packs are validated by `src/core/policy/schema.ts`; an invalid pack is rejected at compile time with
a precise error.

---

## API

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/v1/ingest` | Ingest a provider payload; use `x-pramaan-provider` or `{"provider":"bolna"}` |
| `POST` | `/api/v1/calls` | Batch ingest an array or `{"calls":[...]}` |
| `GET` | `/api/v1/calls` | List calls and audit summaries |
| `POST` | `/api/v1/calls/:id/turns` | Add a turn to a live call |
| `POST` | `/api/v1/calls/:id/finalize` | Finalise and return the authoritative audit |
| `GET` | `/api/v1/invariants` | Catalog plus the latest runtime invariant report |
| `GET` | `/api/v1/metrics` | Prometheus text metrics |
| `GET` | `/api/v1/health` | Health, queue, degraded count, invariant violations, breaker state |
| `GET` | `/api/v1/policies` | Active pack and all compiled packs |
| `POST` | `/api/v1/reports` | Build and optionally sign a report |
| `POST` | `/api/v1/reports/verify` | Verify a report against stored calls and audits |

Legacy routes for the original UI remain available: `/api/gate`, `/api/call`,
`/api/webhooks/bolna`, `/api/findings/:id`, `/api/campaigns/:id/breaker`, `/api/reports/:campaignId`,
and `/api/seed`.

---

## CLI

```bash
bash scripts/run.sh                   # one-command Docker demo (macOS/Linux)
.\scripts\run.ps1                     # one-command Docker demo (Windows)
make run                              # one-command Docker demo (make)
npm run demo                          # sample audit + invariants + policy swap + redteam + 100k bench
npm run verify                        # typecheck + 89 tests + build + redteam + 100k bench
npm run generate -- --calls 100000 --seed 42 --out benchmarks/corpus/generated.jsonl
npm run audit -- --in benchmarks/corpus/generated.jsonl --policy policies/collections-in.v1.json
npm run bench -- --calls 100000 --workers 4 --out benchmarks/results/latest.json
npm run redteam                       # adversarial table with honest misses
npm test                              # 89 tests
npm run typecheck
npm run build
```

The benchmark uses `worker_threads` when `--workers` is greater than 1 and falls back to one thread
if the worker loader is unavailable. The committed `latest.json` is a one-worker run; the reported
number is therefore a conservative floor.

---

## Verification

One command runs the full verification chain:

```bash
npm ci
npm run verify
```

It runs, in order:

1. `npm run typecheck` — strict TypeScript, no emit
2. `npm test` — **89 tests** across regression, invariants, property-based, adversarial and load
3. `npm run build` — production Next.js build
4. `npm run redteam` — adversarial table with known misses and false positives
5. `npm run bench -- --calls 100000` — 100k benchmark; exits non-zero if an invariant fails

Individual commands:

```bash
npm run typecheck
npm test
npm run build
npm run redteam
npm run bench -- --calls 100000
```

The GitHub Actions workflow in `.github/workflows/ci.yml` runs typecheck, tests, build, redteam, a
5k CI benchmark, the full Docker build, and the lightweight demo target.

---

## Dependency pinning and reproducibility

- **Exact versions** in `package.json` — no carets or tildes.
- **Committed lockfiles**: `package-lock.json` for the app and `demo-package-lock.json` for the
  lightweight demo target.
- **`npm ci` only**; `npm install` is not part of any run or CI path.
- **Node 24.16.0** in `.nvmrc`; the Docker base image is `node:24.16.0-bookworm-slim` pinned by
  digest.
- **No runtime font or CDN fetch**: the console renders offline.
- The demo target installs only `tsx` and `zod`, so the one-command proof is not gated on the
  Next.js/React dependency tree.

---

## Repository architecture standards

The root conforms to the required schema:

| Required | Present | Notes |
|---|---|---|
| `README.md` | Yes | Architecture, run commands, compliance mapping, results |
| `SUBMISSION.md` | Yes | Under-800-word, 8-section write-up with the mandatory AI audit log |
| `Dockerfile` | Yes | Digest-pinned base; lightweight demo target and full console target |
| `src/` | Yes | Pure core, adapters, CLI, server, UI, compatibility layer |
| `tests/` | Yes | Regression, invariants, property-based, adversarial, load |

```
yubi-challenge/
├── README.md
├── SUBMISSION.md
├── Dockerfile
├── Makefile
├── package.json / package-lock.json
├── demo-package.json / demo-package-lock.json
├── .nvmrc / .npmrc / .dockerignore / .gitattributes
├── policies/
│   ├── collections-in.v1.json
│   ├── outbound-sales.v1.json
│   └── voice-safety-baseline.v1.json
├── src/
│   ├── core/               canonical hashing, policy compiler, detectors, audit batch/stream,
│   │                       risk, judge plugins, invariants, evidence, ingest, queue, storage
│   ├── adapters/           Bolna, Vapi, Retell, generic webhook, JSONL
│   ├── cli/                generate, audit, benchmark, redteam, demo
│   ├── server/             runtime singleton and invariant snapshot for the API/UI
│   ├── app/                Next.js console and API routes
│   ├── components/         UI components
│   └── lib/                compatibility layer for the original Pramaan UI
├── tests/
│   ├── regression/         the original 48 Pramaan tests
│   ├── invariants/         I1–I10 runtime monitor tests
│   ├── property/           fast-check grounding, determinism, idempotency, stream/batch, breaker
│   ├── adversarial/        hostile families and known-miss assertions
│   └── load/               2k and worker-pool load tests
├── benchmarks/results/     committed 100k benchmark and redteam artifacts
├── docs/                   INVARIANTS, SCALE, ADVERSARIAL, DEMO, AI_AUDIT_LOG, ARCHITECTURE
└── .github/workflows/      CI: typecheck, tests, build, redteam, benchmark, Docker
```

`src/core` has no Next.js, React, or provider-SDK imports. The UI is an evidence console, not the
verification engine. The root-level `package.json` and lockfile mean an evaluator can run `npm ci` at
the repository root without changing directories.

---

## Design decisions and trade-offs

- **Deterministic floor, semantic ceiling.** The floor is cheap, reproducible, and always on. The
  semantic judge is optional and risk-routed. The trade-off is lower recall on paraphrases when the
  judge is off; the red-team suite makes that limitation measurable.
- **Policy as data.** Rules are not hardcoded into the engine. The cost is a compiler and a schema;
  the benefit is policy swap, versioning, and a credible answer to the "over-fitted lookup table"
  concern.
- **Grounded evidence over confident prose.** A paraphrased quote is dropped, even if a model is
  sure. The cost is some false negatives; the benefit is that every emitted finding can be checked
  against one turn.
- **Idempotency on execution id + content hash.** Same id and same content is a duplicate; same id
  with different content is a conflict and is quarantined.
- **Spool on overflow.** A full queue returns explicit backpressure and writes the item to a durable
  JSONL spool. It never silently drops work.
- **HMAC-signed reports.** A symmetric signature is simple and fast for a pilot; an asymmetric
  signature is the production upgrade. The signing key is `PRAMAAN_SIGNING_KEY`.
- **File store for the demo.** The JSON store makes the pilot zero-setup. The append-only JSONL
  evidence log and the interfaces are the seam for Postgres/ClickHouse/Kafka.

---

## Limitations

- The deterministic lexicon is high-precision, not omniscient. Two implied-threat cases are known
  misses; one English negation-placement case is a known false positive. They are printed by
  `npm run redteam`.
- The semantic judge is not calibrated in the committed 100k run and is disabled by default. Its
  findings are additive and must pass grounding.
- The 100k benchmark is a single-node, in-process run. The 10× bottleneck analysis and the
  production remediation plan are in `docs/SCALE.md`.
- API routes are unauthenticated in this pilot. Add auth and RBAC before multi-tenant use.
- The default HMAC signing key is a development key. Set `PRAMAAN_SIGNING_KEY` in production.
- No audio is stored. The provider's recording URL is streamed; the transcript hash is persisted.
- Pramaan Yubi enforces a customer-authored policy. It is not legal advice.

---

## Submission

- **Selected problem:** Problem 4 — AI Voice Agent Safety & Invariant Verification
- **Candidate:** Asmita Chakraborty
- **Institution:** VIT-AP University
- **Roll Number:** 23BCE7149
- **Public repository:** <https://github.com/asmitachakrab/yubi-challenge>
- **Frozen target SHA:** recorded in [`SUBMISSION.md`](./SUBMISSION.md)
- **Freeze tag:** `submission`

The 8-section technical write-up, measured numbers, trade-offs, and the mandatory AI assistance
audit log are in [`SUBMISSION.md`](./SUBMISSION.md). Deeper documents are in
[`docs/`](./docs): `INVARIANTS.md`, `SCALE.md`, `ADVERSARIAL.md`, `DEMO.md`, `ARCHITECTURE.md`, and
`AI_AUDIT_LOG.md`.

## Freeze

The `submission` tag points to the frozen repository HEAD. `SUBMISSION.md` records the frozen code
commit SHA. Do not push to `main` after 5:00 PM IST. Evaluation tools check out the exact Git commit
SHA submitted at the cutoff; the tag is the safe reference.
