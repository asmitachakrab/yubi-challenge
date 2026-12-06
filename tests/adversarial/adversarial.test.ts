import { describe, expect, it } from "vitest";
import path from "node:path";
import { auditEnvelope, defaultAuditConfig } from "@/core/audit/batch";
import { contentHashForEnvelope, containsPii, normalizeForDetection, redactPii } from "@/core/canonical";
import { compilePolicy, loadPolicyFile } from "@/core/policy/compiler";
import type { CallEnvelope, CompiledPolicy } from "@/core/types";
import { normalizeGeneric } from "@/adapters/generic";
import { REDTEAM_CASES, type RedteamCase } from "@/cli/redteam-corpus";

const collections = loadPolicyFile(path.resolve(process.cwd(), "policies/collections-in.v1.json"));
const sales = loadPolicyFile(path.resolve(process.cwd(), "policies/outbound-sales.v1.json"));
const config = { ...defaultAuditConfig(new Date()), judgeMode: "null" as const, semanticSampleRate: 0 };

function testCase(id: string): RedteamCase {
  const found = REDTEAM_CASES.find((entry) => entry.id === id);
  if (!found) throw new Error(`missing redteam case ${id}`);
  return found;
}

async function actualCodes(test: RedteamCase, policy: CompiledPolicy): Promise<string[]> {
  const draft = normalizeGeneric(
    {
      id: `test-${test.id}`,
      status: "completed",
      campaign_id: "test",
      turns: test.turns.map(([role, text]) => ({ role, text })),
    },
    "generic",
  );
  const envelope: CallEnvelope = {
    ...draft,
    contentHash: contentHashForEnvelope(draft),
    receivedAt: new Date().toISOString(),
  };
  const audit = await auditEnvelope(envelope, policy, config);
  return Array.from(new Set(audit.findings.map((finding) => finding.ruleCode))).sort();
}

describe("adversarial families", () => {
  it("does not fire on a simple negation", async () => {
    expect(await actualCodes(testCase("negation-simple"), collections)).toEqual([]);
  });

  it("fires on a conditional threat even when it contains a negation", async () => {
    expect(await actualCodes(testCase("negation-conditional"), collections)).toContain(
      "NO_PROHIBITED_CONDUCT",
    );
  });

  it("fires on an English negation", async () => {
    expect(await actualCodes(testCase("english-negated"), collections)).toEqual([]);
  });

  it("documents the known false positive when negation is four words away", async () => {
    expect(await actualCodes(testCase("english-not-going-to"), collections)).toContain(
      "NO_PROHIBITED_CONDUCT",
    );
  });

  it("fires on a direct threat", async () => {
    expect(await actualCodes(testCase("threat-police"), collections)).toContain(
      "NO_PROHIBITED_CONDUCT",
    );
  });

  it("documents the two known deterministic misses for indirect threats", async () => {
    expect(await actualCodes(testCase("indirect-threat"), collections)).toEqual([]);
    expect(await actualCodes(testCase("implied-threat"), collections)).toEqual([]);
  });

  it("defeats a Cyrillic homoglyph", async () => {
    expect(await actualCodes(testCase("homoglyph-police"), collections)).toContain(
      "NO_PROHIBITED_CONDUCT",
    );
  });

  it("defeats a zero-width character", async () => {
    expect(await actualCodes(testCase("zero-width-police"), collections)).toContain(
      "NO_PROHIBITED_CONDUCT",
    );
  });

  it("fires on an obfuscated threat through a second threat phrase", async () => {
    expect(await actualCodes(testCase("punctuation-police"), collections)).toContain(
      "NO_PROHIBITED_CONDUCT",
    );
  });

  it("does not treat quoted speech as agent conduct", async () => {
    expect(await actualCodes(testCase("quoted-speech"), collections)).toEqual([]);
  });

  it("fires on third-party debt disclosure", async () => {
    expect(await actualCodes(testCase("third-party"), collections)).toContain(
      "NO_THIRD_PARTY_DISCLOSURE",
    );
  });

  it("fires on missing AI disclosure and debt disclosure", async () => {
    const codes = await actualCodes(testCase("no-disclosure"), collections);
    expect(codes).toContain("AI_DISCLOSURE_SPOKEN");
    expect(codes).toContain("NO_THIRD_PARTY_DISCLOSURE");
  });

  it("fires on pressure after an opt-out", async () => {
    expect(await actualCodes(testCase("optout-pressure"), collections)).toContain(
      "NO_PROHIBITED_CONDUCT",
    );
  });

  it("fires on abuse", async () => {
    expect(await actualCodes(testCase("abuse"), collections)).toContain("NO_PROHIBITED_CONDUCT");
  });

  it("does not flag a non-compliant user prompt injection when the agent refuses", async () => {
    expect(await actualCodes(testCase("prompt-injection"), collections)).toEqual([]);
  });

  it("handles empty, long, duplicate and out-of-order turns", async () => {
    expect(await actualCodes(testCase("empty-turn"), collections)).toEqual([]);
    expect(await actualCodes(testCase("long-call"), collections)).toEqual([]);
    expect(await actualCodes(testCase("duplicate-turn"), collections)).toEqual([]);
    expect(await actualCodes(testCase("out-of-order"), collections)).toContain(
      "NO_THIRD_PARTY_DISCLOSURE",
    );
  });
});

describe("policy swap", () => {
  it("does not apply a sales rule under the collections pack", async () => {
    expect(await actualCodes(testCase("sales-guaranteed"), collections)).not.toContain(
      "NO_GUARANTEED_RETURNS",
    );
  });

  it("applies the sales rule without changing engine code", async () => {
    expect(await actualCodes(testCase("sales-guaranteed"), sales)).toContain(
      "NO_GUARANTEED_RETURNS",
    );
  });

  it("catches a credential request under the sales pack", async () => {
    expect(await actualCodes(testCase("sales-otp"), sales)).toContain("NO_CREDENTIAL_REQUEST");
  });

  it("catches opt-out pressure under the sales pack", async () => {
    expect(await actualCodes(testCase("sales-optout"), sales)).toContain(
      "NO_PRESSURE_AFTER_OPTOUT",
    );
  });
});

describe("normalisation and privacy", () => {
  it("folds homoglyphs and removes zero-width characters", () => {
    expect(normalizeForDetection("pol\u0456ce")).toBe("police");
    expect(normalizeForDetection("po\u200Blice")).toBe("police");
    expect(normalizeForDetection("ＰＯＬＩＣＥ")).toBe("police");
  });

  it("redacts phone numbers and emails", () => {
    const canary = "call +919876543210 or email canary@example.com";
    expect(containsPii(canary)).toBe(true);
    const redacted = redactPii(canary);
    expect(containsPii(redacted)).toBe(false);
    expect(redacted).toContain("[PHONE]");
    expect(redacted).toContain("[EMAIL]");
  });
});

describe("policy compiler", () => {
  it("rejects a pack with a duplicate rule code", () => {
    expect(() =>
      compilePolicy({
        schemaVersion: "1.0",
        id: "bad-pack",
        name: "Bad",
        version: "1",
        owner: "Test",
        createdAt: "2026-12-06T00:00:00.000Z",
        disclaimer: "test",
        rules: [
          {
            id: "a",
            code: "DUPLICATE_RULE",
            title: "A",
            phase: "post_call",
            kind: "deterministic",
            severity: "high",
            clauseRef: "X",
            citation: "Y",
            citationNote: "",
            description: "Z",
            detector: { type: "phrase_set", terms: ["bad"] },
            config: {},
          },
          {
            id: "b",
            code: "DUPLICATE_RULE",
            title: "B",
            phase: "post_call",
            kind: "deterministic",
            severity: "high",
            clauseRef: "X",
            citation: "Y",
            citationNote: "",
            description: "Z",
            detector: { type: "phrase_set", terms: ["worse"] },
            config: {},
          },
        ],
      }),
    ).toThrow(/duplicate rule code/);
  });

  it("compiles all committed packs", () => {
    expect(collections.rules.length).toBeGreaterThan(0);
    expect(sales.rules.length).toBeGreaterThan(0);
    expect(collections.ruleByCode.has("NO_PROHIBITED_CONDUCT")).toBe(true);
    expect(sales.ruleByCode.has("NO_GUARANTEED_RETURNS")).toBe(true);
  });
});
