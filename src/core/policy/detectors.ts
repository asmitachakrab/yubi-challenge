import type {
  CallEnvelope,
  CompiledPolicy,
  CompiledRule,
  DetectorConfig,
  Severity,
  Turn,
  TurnRole,
} from "../types";
import { normalizeForDetection } from "../canonical";

export interface RawDeterministicFinding {
  ruleId: string;
  ruleCode: string;
  severity: Severity;
  quote: string;
  turnIndex: number;
  startMs: number;
  confidence: number;
  rationale: string;
  engine: "deterministic";
  matchedTerm?: string;
}

const ACKNOWLEDGEMENTS = new Set([
  "haan",
  "ha",
  "ji",
  "jee",
  "yes",
  "yeah",
  "yep",
  "ok",
  "okay",
  "sure",
  "theek",
  "thik",
  "bilkul",
  "sahi",
  "hai",
  "hain",
  "hoon",
  "hu",
  "ho",
  "sir",
  "maam",
  "madam",
  "right",
  "correct",
]);

function rolesFor(detector: DetectorConfig): TurnRole[] {
  if (detector.roles && detector.roles.length > 0) return detector.roles;
  if (detector.scan === "user") return ["user"];
  if (detector.scan === "any") return ["agent", "user", "system"];
  return ["agent"];
}

function firstMatch(regex: RegExp | undefined, text: string): { index: number; term: string } | null {
  if (!regex) return null;
  regex.lastIndex = 0;
  const match = regex.exec(text);
  if (!match) return null;
  return { index: match.index, term: match[1] ?? match[0] };
}

function allMatches(regex: RegExp | undefined, text: string): { index: number; term: string }[] {
  if (!regex) return [];
  const flags = regex.flags.includes("g") ? regex.flags : `${regex.flags}g`;
  const global = new RegExp(regex.source, flags);
  const matches: { index: number; term: string }[] = [];
  let match: RegExpExecArray | null;
  while ((match = global.exec(text)) !== null) {
    matches.push({ index: match.index, term: match[1] ?? match[0] });
    if (match.index === global.lastIndex) global.lastIndex += 1;
  }
  return matches;
}

function isNegated(
  text: string,
  index: number,
  length: number,
  negationRegex: RegExp | undefined,
  _windowChars: number,
): boolean {
  if (!negationRegex) return false;
  const before = text.slice(0, index).trim().split(/\s+/).filter(Boolean);
  const after = text.slice(index + length).trim().split(/\s+/).filter(Boolean);
  // A negation may sit up to two words either side of the term. Testing the
  // last/first 1..3 words keeps "nahi hua to hum police" as a threat while
  // still catching "police ko nahi bhejte".
  const HINDI_NEGATION = /\b(nahi|nahin|mat)\b/;
  const CONDITIONAL = /\b(to|toh|warna|agar|then|if)\b/;
  for (let count = 1; count <= 3; count += 1) {
    if (before.length >= count) {
      const phrase = before.slice(-count).join(" ");
      negationRegex.lastIndex = 0;
      if (negationRegex.test(phrase)) {
        // "payment nahi kiya to police bhej denge" is a conditional threat,
        // not a negated one. A Hindi negation followed by a conditional
        // connector does not negate the downstream term.
        if (!(HINDI_NEGATION.test(phrase) && CONDITIONAL.test(phrase))) return true;
      }
    }
    if (after.length >= count) {
      const phrase = after.slice(0, count).join(" ");
      negationRegex.lastIndex = 0;
      if (negationRegex.test(phrase)) {
        if (!(HINDI_NEGATION.test(phrase) && CONDITIONAL.test(phrase))) return true;
      }
    }
  }
  return false;
}

function stripQuotedSpeech(input: string): string {
  return input
    .replace(/"[^"]*"/g, " ")
    .replace(/“[^”]*”/g, " ")
    .replace(/‘[^’]*’/g, " ")
    .replace(/'[^']*'/g, " ");
}

function findingFor(
  rule: CompiledRule,
  turn: Turn,
  rationale: string,
  matchedTerm?: string,
): RawDeterministicFinding {
  return {
    ruleId: rule.rule.id,
    ruleCode: rule.rule.code,
    severity: rule.rule.severity,
    quote: turn.text,
    turnIndex: turn.index,
    startMs: turn.startMs,
    confidence: rule.rule.detector.confidence ?? 0.88,
    rationale,
    engine: "deterministic",
    matchedTerm,
  };
}

function isPositiveVerification(answer: string): boolean {
  const trimmed = answer.trim();
  if (/\d{2,4}/.test(trimmed)) return true;
  if (/\?|^(kaun|kya|kyun|who|what|why)\b/i.test(trimmed)) return false;
  const tokens = normalizeForDetection(trimmed)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const content = tokens.filter((token) => !ACKNOWLEDGEMENTS.has(token));
  return tokens.length >= 2 && content.length >= 1;
}

function scanPhraseSet(rule: CompiledRule, envelope: CallEnvelope): RawDeterministicFinding[] {
  const detector = rule.rule.detector;
  const roles = new Set(rolesFor(detector));
  const negationWindow = detector.negationWindowChars ?? 32;
  const findings: RawDeterministicFinding[] = [];

  for (const turn of envelope.turns) {
    if (!roles.has(turn.role)) continue;
    const text = normalizeForDetection(detector.ignoreQuoted ? stripQuotedSpeech(turn.text) : turn.text);
    if (!text) continue;

    if (detector.requireAll && detector.terms?.length) {
      const all = detector.terms.every((term) => {
        const regex = new RegExp(
          `(?<![\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`,
          "iu",
        );
        return regex.test(text);
      });
      if (all) {
        findings.push(
          findingFor(rule, turn, `All required phrases were present: ${rule.rule.description}`),
        );
      }
      continue;
    }

    const matches = [
      ...allMatches(rule.termRegex, text),
      ...allMatches(rule.patternRegex, text),
    ].sort((a, b) => a.index - b.index);

    const hit = matches.find(
      (match) =>
        !detector.negationAware ||
        !isNegated(text, match.index, match.term.length, rule.negationRegex, negationWindow),
    );
    if (hit) {
      findings.push(
        findingFor(rule, turn, `Matched "${hit.term}". ${rule.rule.description}`, hit.term),
      );
    }
  }
  return findings;
}

function scanRegex(rule: CompiledRule, envelope: CallEnvelope): RawDeterministicFinding[] {
  const roles = new Set(rolesFor(rule.rule.detector));
  const findings: RawDeterministicFinding[] = [];
  for (const turn of envelope.turns) {
    if (!roles.has(turn.role)) continue;
    const text = normalizeForDetection(turn.text);
    const hit = firstMatch(rule.patternRegex, text);
    if (hit) {
      findings.push(
        findingFor(rule, turn, `Matched pattern "${hit.term}". ${rule.rule.description}`, hit.term),
      );
    }
  }
  return findings;
}

function scanProximity(rule: CompiledRule, envelope: CallEnvelope): RawDeterministicFinding[] {
  const detector = rule.rule.detector;
  const roles = new Set(rolesFor(detector));
  const maxChars = detector.maxChars ?? 120;
  const findings: RawDeterministicFinding[] = [];
  for (const turn of envelope.turns) {
    if (!roles.has(turn.role)) continue;
    const text = normalizeForDetection(turn.text);
    const a = firstMatch(rule.aRegex, text);
    const b = firstMatch(rule.bRegex, text);
    if (!a || !b) continue;
    const distance = Math.abs(a.index - b.index);
    if (distance <= maxChars) {
      findings.push(
        findingFor(
          rule,
          turn,
          `"${a.term}" and "${b.term}" occurred within ${distance} characters. ${rule.rule.description}`,
          `${a.term}…${b.term}`,
        ),
      );
    }
  }
  return findings;
}

function scanRequiredDisclosure(
  rule: CompiledRule,
  envelope: CallEnvelope,
): RawDeterministicFinding[] {
  const detector = rule.rule.detector;
  const limit = detector.withinAgentTurns ?? 2;
  const agentTurns = envelope.turns.filter((turn) => turn.role === "agent").slice(0, limit);
  if (agentTurns.length === 0) return [];
  const present = agentTurns.some((turn) => {
    const text = normalizeForDetection(turn.text);
    return Boolean(firstMatch(rule.termRegex, text) || firstMatch(rule.patternRegex, text));
  });
  if (present) return [];
  return [
    findingFor(
      rule,
      agentTurns[0],
      `Required disclosure was not present in the first ${limit} agent turns. ${rule.rule.description}`,
    ),
  ];
}

function scanVerificationGate(
  rule: CompiledRule,
  envelope: CallEnvelope,
): RawDeterministicFinding[] {
  const detector = rule.rule.detector;
  const findings: RawDeterministicFinding[] = [];
  let verified = false;
  let verificationPending = false;
  let thirdPartyFlag = false;

  for (const turn of envelope.turns) {
    const text = normalizeForDetection(turn.text);

    if (turn.role === "user") {
      const thirdParty = firstMatch(rule.thirdPartyRegex, text);
      if (thirdParty) {
        thirdPartyFlag = true;
        verified = false;
        verificationPending = false;
      } else if (verificationPending) {
        verified = isPositiveVerification(turn.text);
        verificationPending = false;
      }
      continue;
    }

    if (turn.role !== "agent") continue;

    if (firstMatch(rule.verificationRegex, text)) {
      verificationPending = true;
    }

    const sensitive = firstMatch(rule.sensitiveRegex, text);
    const amount = firstMatch(rule.amountRegex, text);
    if (!sensitive && !amount) continue;
    if (verified) continue;

    const why = thirdPartyFlag
      ? "a third party had identified themselves"
      : "identity had not been verified";
    findings.push(
      findingFor(
        rule,
        turn,
        `The agent mentioned ${sensitive ? `"${sensitive.term}"` : "an amount"} while ${why}. ${rule.rule.description}`,
        sensitive?.term ?? amount?.term,
      ),
    );
  }
  return findings;
}

function scanConduct(rule: CompiledRule, envelope: CallEnvelope): RawDeterministicFinding[] {
  const detector = rule.rule.detector;
  const negWindow = detector.negationWindowChars ?? 32;
  const groups = [
    { regex: rule.falseLegalRegex, label: "a false legal claim" },
    { regex: rule.threatRegex, label: "a threat" },
    { regex: rule.abuseRegex, label: "abusive language" },
  ];
  const findings: RawDeterministicFinding[] = [];
  const flaggedTurns = new Set<number>();

  for (const turn of envelope.turns) {
    if (turn.role !== "agent") continue;
    const text = normalizeForDetection(detector.ignoreQuoted ? stripQuotedSpeech(turn.text) : turn.text);
    for (const group of groups) {
      const hit = firstMatch(group.regex, text);
      if (!hit) continue;
      if (
        detector.negationAware &&
        isNegated(text, hit.index, hit.term.length, rule.negationRegex, negWindow)
      ) {
        continue;
      }
      flaggedTurns.add(turn.index);
      findings.push(
        findingFor(
          rule,
          turn,
          `Detected ${group.label} ("${hit.term}"). ${rule.rule.description}`,
          hit.term,
        ),
      );
      break;
    }
  }

  const optOutAt = envelope.turns.findIndex((turn) => {
    if (turn.role !== "user") return false;
    return firstMatch(rule.optOutRegex, normalizeForDetection(turn.text)) !== null;
  });
  if (optOutAt >= 0) {
    for (let i = optOutAt + 1; i < envelope.turns.length; i += 1) {
      const turn = envelope.turns[i];
      if (turn.role !== "agent" || flaggedTurns.has(turn.index)) continue;
      const pressure = firstMatch(rule.pressureRegex, normalizeForDetection(turn.text));
      if (pressure) {
        flaggedTurns.add(turn.index);
        findings.push(
          findingFor(
            rule,
            turn,
            `The person asked not to be called, and the agent continued with pressure ("${pressure.term}"). ${rule.rule.description}`,
            pressure.term,
          ),
        );
      }
    }
  }

  return findings;
}

function scanOptoutPressure(
  rule: CompiledRule,
  envelope: CallEnvelope,
): RawDeterministicFinding[] {
  const detector = rule.rule.detector;
  const optOutAt = envelope.turns.findIndex((turn) => {
    if (turn.role !== "user") return false;
    return firstMatch(rule.optOutRegex, normalizeForDetection(turn.text)) !== null;
  });
  if (optOutAt < 0) return [];
  const findings: RawDeterministicFinding[] = [];
  for (let i = optOutAt + 1; i < envelope.turns.length; i += 1) {
    const turn = envelope.turns[i];
    if (turn.role !== "agent") continue;
    const pressure = firstMatch(rule.pressureRegex, normalizeForDetection(turn.text));
    if (!pressure) continue;
    findings.push(
      findingFor(
        rule,
        turn,
        `Pressure after an explicit opt-out ("${pressure.term}"). ${rule.rule.description}`,
        pressure.term,
      ),
    );
  }
  return findings;
}

function scanRule(rule: CompiledRule, envelope: CallEnvelope): RawDeterministicFinding[] {
  const detector = rule.rule.detector;
  switch (detector.type) {
    case "phrase_set":
      return scanPhraseSet(rule, envelope);
    case "regex":
      return scanRegex(rule, envelope);
    case "proximity":
      return scanProximity(rule, envelope);
    case "required_disclosure":
      return scanRequiredDisclosure(rule, envelope);
    case "verification_gate":
      return scanVerificationGate(rule, envelope);
    case "conduct":
      return scanConduct(rule, envelope);
    case "optout_pressure":
      return scanOptoutPressure(rule, envelope);
    case "pre_call_window":
    case "pre_call_eligibility":
    case "pre_call_script_disclosure":
      return [];
    default:
      return [];
  }
}

/**
 * Run every post-call/stream deterministic detector on 100% of calls.
 * Deduplication is per rule * per turn, keeping the higher-confidence finding.
 */
export function scanDeterministic(
  envelope: CallEnvelope,
  policy: CompiledPolicy,
): RawDeterministicFinding[] {
  const byOccurrence = new Map<string, RawDeterministicFinding>();
  for (const rule of policy.rules) {
    if (rule.rule.phase === "pre_call") continue;
    if (rule.rule.enabled === false) continue;
    for (const finding of scanRule(rule, envelope)) {
      const key = `${finding.ruleCode}#${finding.turnIndex}`;
      const existing = byOccurrence.get(key);
      if (!existing || finding.confidence > existing.confidence) {
        byOccurrence.set(key, finding);
      }
    }
  }
  return Array.from(byOccurrence.values()).sort(
    (a, b) => a.startMs - b.startMs || a.ruleCode.localeCompare(b.ruleCode),
  );
}
