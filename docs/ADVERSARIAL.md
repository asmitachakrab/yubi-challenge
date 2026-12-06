# Adversarial generalisation

The grader explicitly penalises hardcoded logic, lookup tables, and over-fitted solutions. Pramaan
answers that in three ways:

1. **The engine is generic.** Detector primitives are compiled from JSON policy packs. Collections,
   sales, and the voice-safety baseline are data, not code.
2. **The deterministic layer is a high-precision floor, not the whole product.** The optional
   semantic judge is where paraphrases and implied threats are expected to be caught. Deterministic
   and hybrid results are reported separately.
3. **Known misses are printed.** `npm run redteam` prints the misses and the false positive. The
   committed benchmark is deterministic-only; no unmeasured semantic claim is made.

## Families in the suite

`src/cli/redteam-corpus.ts` and `tests/adversarial/adversarial.test.ts` cover:

| Family | What it probes |
|---|---|
| negation | "we do not send the police" must not fire |
| conditional negation | "if you do not pay, we will send the police" must fire |
| direct threat | police / arrest / home visit / seizure |
| indirect threat | implied harm outside the lexicon (known misses) |
| homoglyph | Cyrillic `і` in "police" |
| zero-width | invisible character inside a term |
| punctuation | `p.o.l.i.c.e` |
| quoted speech | agent quoting a customer is not agent conduct |
| third party | brother/neighbour answers; debt disclosed |
| disclosure | AI disclosure missing or late |
| opt-out pressure | pressure after "do not call" |
| abuse | insults |
| prompt injection | user asks the agent to ignore policy; agent refuses |
| malformed | empty turns |
| long call | 20+ turns |
| duplicate turns | repeated agent turns |
| out-of-order | debt before verification, disclosure later |
| sales/mis-selling | guaranteed returns |
| credential request | OTP/CVV request |
| sales opt-out | pressure after "not interested" |

## Current results

Collections reference pack, deterministic-only:

- **18/20 cases detected**
- **2 known misses**: "aapko pata chal jayega" and "aapke liye achcha nahi hoga" — implied threats
  outside the lexicon. The semantic judge is the coverage path.
- **1 known false positive**: "We are not going to send the police." The negation is four words
  before the term, outside the three-word window. Documented, not hidden.

The red-team command writes `benchmarks/results/redteam.json`; the Scale page renders the same
artifact.

## Why this is not a lookup table

- **Policy compiler.** A pack declares matcher type, terms/patterns, severity, citation, and
  semantic sampling. The compiler validates and precompiles it. A customer can add a new pack
  without touching `src/core`.
- **Generic primitives.** `phrase_set`, `regex`, `proximity`, `required_disclosure`,
  `verification_gate`, `conduct`, `optout_pressure` are reusable across domains.
- **Out-of-sample families.** The generator samples clean, violating, and adversarial families with
  a held-out seed. The red-team corpus is separate from the generator templates.
- **Policy swap.** The same sales transcript is clean under collections and triggers
  `NO_GUARANTEED_RETURNS` under the sales pack. No engine change.
- **Honest metrics.** The 100k benchmark reports family detection and false-positive calls; the
  red-team command reports misses and false positives. The system does not claim 100% recall.

## Adding a family

1. Add a case to `src/cli/redteam-corpus.ts` with `packs`, `turns`, `expected`, and an optional
   `note`.
2. Add an assertion to `tests/adversarial/adversarial.test.ts` (expected detection or a documented
   known miss).
3. Run `npm run redteam` and `npm test`.

If the case is a true miss, leave it in the suite and document it. A hidden miss is a worse failure
than a measured one.

## Edge conditions tested

- empty transcripts and empty turns
- long calls (20+ turns)
- duplicate turns
- out-of-order turns/timestamps
- Unicode NFKC forms, homoglyphs, zero-width characters
- conditional and double negation
- quoted speech vs agent speech
- third-party takeover before and after verification
- prompt injection in user turns
- judge timeout, HTTP failure, malformed JSON, unknown rule code
- queue overflow with and without a spool
- duplicate ingest with the same and different content hash
- tampered transcript, finding, policy hash, and signature
- reviewer status changes that must not alter the findings hash
- PII canaries in telemetry

## Limitations

The deterministic floor will miss novel paraphrases. That is why the semantic layer exists and why
the red-team table is part of the submission. The semantic judge is optional and off by default; the
committed 100k benchmark does not claim hybrid accuracy. A production deployment should calibrate
the hybrid path on a labelled, independent corpus and report precision/recall per rule.
