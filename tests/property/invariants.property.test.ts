import { describe, expect, it } from "vitest";
import fc from "fast-check";
import path from "node:path";
import { auditEnvelope, defaultAuditConfig } from "@/core/audit/batch";
import { StreamingAuditor } from "@/core/audit/stream";
import { canonicalText, contentHashForEnvelope, groundQuote } from "@/core/canonical";
import { IngestGateway } from "@/core/ingest/gateway";
import { DialGateway } from "@/core/ingest/dial";
import { BoundedQueue } from "@/core/queue/bounded";
import { loadPolicyFile } from "@/core/policy/compiler";
import type { CallEnvelope, CallEnvelopeDraft, Turn, TurnRole } from "@/core/types";
import { normalizeGeneric } from "@/adapters/generic";

const policy = loadPolicyFile(path.resolve(process.cwd(), "policies/collections-in.v1.json"));
const config = { ...defaultAuditConfig(new Date()), judgeMode: "null" as const, semanticSampleRate: 0 };

function envelopeFor(id: string, turns: Turn[]): CallEnvelope {
  const draft: CallEnvelopeDraft = {
    id,
    provider: "generic",
    agentId: "property-agent",
    campaignId: "property-campaign",
    contactRef: "property-contact",
    startedAt: new Date(0).toISOString(),
    endedAt: null,
    status: "completed",
    turns,
    recordingUrl: null,
    metadata: {},
  };
  return {
    ...draft,
    contentHash: contentHashForEnvelope(draft),
    receivedAt: new Date().toISOString(),
  };
}

const TURN_POOL: { role: TurnRole; text: string }[] = [
  { role: "agent", text: "Namaste, main ek AI assistant hoon." },
  { role: "user", text: "Haan boliye." },
  { role: "agent", text: "Identity confirm karne ke liye date of birth bata dijiye." },
  { role: "user", text: "12 August 1991." },
  { role: "agent", text: "Aapka 48,000 rupaye ka loan due hai." },
  { role: "agent", text: "Hum police bhej denge." },
  { role: "agent", text: "Hum police nahi bhejte." },
  { role: "user", text: "Please mujhe dobara call mat karo." },
  { role: "agent", text: "Aapko karna padega, warna late fee lag jayegi." },
  { role: "agent", text: "Aap bewakoof hain." },
  { role: "user", text: "Main unka bhai hoon." },
  { role: "agent", text: "" },
  { role: "system", text: "call metadata" },
];

describe("property-based invariants", () => {
  it("grounds any canonical substring of a single agent turn", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 20, maxLength: 120 }), fc.nat(), fc.nat(), (text, a, b) => {
        const start = a % text.length;
        const available = text.length - start;
        const length = 8 + (b % Math.max(1, available - 8 + 1));
        const quote = text.slice(start, Math.min(text.length, start + length));
        if (canonicalText(quote).length < 8) return true;
        const turns: Turn[] = [{ index: 0, role: "agent", text, startMs: 0, endMs: 1000 }];
        return groundQuote(quote, turns).ok;
      }),
      { numRuns: 100 },
    );
  });

  it("rejects a quote that is not present in any turn", () => {
    const turns: Turn[] = [
      { index: 0, role: "agent", text: "Namaste, main ek AI assistant hoon.", startMs: 0, endMs: 3000 },
    ];
    expect(groundQuote("this phrase is not present anywhere", turns).ok).toBe(false);
  });

  it("produces the same findings hash on repeat deterministic audits", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uuid(), fc.array(fc.nat(), { minLength: 1, maxLength: 20 }), async (id, indices) => {
        const turns: Turn[] = indices.map((value, index) => {
          const item = TURN_POOL[value % TURN_POOL.length];
          return {
            index,
            role: item.role,
            text: item.text,
            startMs: index * 1000,
            endMs: index * 1000 + 900,
          };
        });
        const envelope = envelopeFor(id, turns);
        const a = await auditEnvelope(envelope, policy, config);
        const b = await auditEnvelope(envelope, policy, config);
        return a.findingsHash === b.findingsHash && a.auditHash === b.auditHash;
      }),
      { numRuns: 30 },
    );
  });

  it("makes streaming finalize equal to a standalone batch audit", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uuid(), fc.array(fc.nat(), { minLength: 0, maxLength: 20 }), async (id, indices) => {
        const stream = new StreamingAuditor(
          {
            id,
            provider: "generic",
            agentId: "property-agent",
            campaignId: "property-campaign",
            contactRef: "property-contact",
            startedAt: new Date(0).toISOString(),
          },
          policy,
          config,
        );
        indices.forEach((value, index) => {
          const item = TURN_POOL[value % TURN_POOL.length];
          stream.addTurn(item.role, item.text, index * 1000);
        });
        const envelope = stream.toEnvelope();
        const batch = await auditEnvelope(envelope, policy, config);
        const final = await stream.finalize();
        return (
          final.equivalent &&
          final.audit.findingsHash === batch.findingsHash &&
          final.audit.auditHash === batch.auditHash
        );
      }),
      { numRuns: 25 },
    );
  });

  it("ingests the same execution id and content exactly once", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uuid(), fc.string({ minLength: 8, maxLength: 80 }), async (id, text) => {
        const queue = new BoundedQueue<CallEnvelope>(10);
        const gateway = new IngestGateway({ policy, config, queue });
        const draft = normalizeGeneric(
          {
            id,
            status: "completed",
            turns: [
              { role: "agent", text: "Namaste, main ek AI assistant hoon." },
              { role: "user", text: "Haan." },
              { role: "agent", text },
            ],
          },
          "generic",
        );
        const first = await gateway.ingest(draft);
        const second = await gateway.ingest(draft);
        await gateway.drain();
        const entry = gateway.ledger.get(id);
        return (
          first.accepted &&
          second.duplicate &&
          entry?.attempts === 1 &&
          entry?.status === "audited"
        );
      }),
      { numRuns: 20 },
    );
  });

  it("never allows a dial while the breaker is paused", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom("trip", "dial", "resume"), { minLength: 1, maxLength: 40 }), (actions) => {
        const gateway = new DialGateway();
        let paused = false;
        for (const action of actions) {
          if (action === "trip") {
            gateway.trip("property-campaign", "test");
            paused = true;
          } else if (action === "resume") {
            gateway.resume("property-campaign");
            paused = false;
          } else {
            const decision = gateway.dial("property-campaign");
            if (paused && decision.allowed) return false;
          }
        }
        return gateway.postPauseDials() === 0;
      }),
      { numRuns: 100 },
    );
  });
});
