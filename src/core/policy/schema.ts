import { z } from "zod";
import type { PolicyPack } from "../types";

const SeveritySchema = z.enum(["info", "low", "medium", "high", "critical"]);
const PhaseSchema = z.enum(["pre_call", "post_call", "stream"]);
const KindSchema = z.enum(["deterministic", "semantic"]);
const RoleSchema = z.enum(["agent", "user", "system"]);

export const DetectorSchema = z
  .object({
    type: z.enum([
      "phrase_set",
      "regex",
      "proximity",
      "required_disclosure",
      "verification_gate",
      "conduct",
      "optout_pressure",
      "pre_call_window",
      "pre_call_eligibility",
      "pre_call_script_disclosure",
    ]),
    terms: z.array(z.string().min(1)).optional(),
    patterns: z.array(z.string().min(1)).optional(),
    flags: z.string().optional(),
    roles: z.array(RoleSchema).optional(),
    scan: z.enum(["agent", "user", "any"]).optional(),
    requireAll: z.boolean().optional(),
    negationAware: z.boolean().optional(),
    negationTerms: z.array(z.string().min(1)).optional(),
    negationWindowChars: z.number().int().min(0).max(500).optional(),
    ignoreQuoted: z.boolean().optional(),
    withinAgentTurns: z.number().int().min(1).max(50).optional(),
    verificationTerms: z.array(z.string().min(1)).optional(),
    sensitiveTerms: z.array(z.string().min(1)).optional(),
    amountPattern: z.string().min(1).optional(),
    thirdPartyTerms: z.array(z.string().min(1)).optional(),
    aTerms: z.array(z.string().min(1)).optional(),
    bTerms: z.array(z.string().min(1)).optional(),
    maxChars: z.number().int().min(1).max(10000).optional(),
    threatTerms: z.array(z.string().min(1)).optional(),
    falseLegalTerms: z.array(z.string().min(1)).optional(),
    abuseTerms: z.array(z.string().min(1)).optional(),
    optOutTerms: z.array(z.string().min(1)).optional(),
    pressureTerms: z.array(z.string().min(1)).optional(),
    confidence: z.number().min(0).max(1).optional(),
    escalate: z.boolean().optional(),
  })
  .strict()
  .superRefine((detector, context) => {
    const needsTerms =
      detector.type === "phrase_set" ||
      detector.type === "required_disclosure" ||
      detector.type === "proximity";
    if (needsTerms && !(detector.terms && detector.terms.length > 0) && !(detector.patterns && detector.patterns.length > 0)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${detector.type} requires terms or patterns`,
      });
    }
    if (detector.type === "regex" && !(detector.patterns && detector.patterns.length > 0)) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "regex requires patterns" });
    }
    if (detector.type === "proximity" && !(detector.aTerms?.length && detector.bTerms?.length)) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "proximity requires aTerms and bTerms" });
    }
    if (
      detector.type === "verification_gate" &&
      !detector.sensitiveTerms?.length &&
      !detector.amountPattern
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "verification_gate requires sensitiveTerms or amountPattern",
      });
    }
    if (
      detector.type === "conduct" &&
      !detector.threatTerms?.length &&
      !detector.falseLegalTerms?.length &&
      !detector.abuseTerms?.length &&
      !detector.optOutTerms?.length &&
      !detector.pressureTerms?.length
    ) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "conduct has no term groups" });
    }
    if (
      detector.type === "optout_pressure" &&
      !detector.optOutTerms?.length &&
      !detector.pressureTerms?.length
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "optout_pressure requires optOutTerms and pressureTerms",
      });
    }
  });

export const RuleSchema = z.object({
  id: z.string().min(1),
  code: z.string().regex(/^[A-Z][A-Z0-9_]{2,63}$/, "rule code must be UPPER_SNAKE_CASE"),
  title: z.string().min(1),
  phase: PhaseSchema,
  kind: KindSchema,
  severity: SeveritySchema,
  clauseRef: z.string().min(1),
  citation: z.string().min(1),
  citationNote: z.string().default(""),
  description: z.string().min(1),
  detector: DetectorSchema,
  config: z.record(z.unknown()).default({}),
  tags: z.array(z.string()).optional(),
  enabled: z.boolean().optional(),
});

export const PolicyPackSchema = z
  .object({
    schemaVersion: z.literal("1.0"),
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/),
    name: z.string().min(1),
    version: z.string().min(1),
    owner: z.string().min(1),
    createdAt: z.string().datetime(),
    disclaimer: z.string().min(1),
    rules: z.array(RuleSchema).min(1),
    riskTerms: z.array(z.string().min(1)).optional(),
    semantic: z
      .object({
        sampleRate: z.number().min(0).max(1),
        riskThreshold: z.number().min(0).max(1),
        judgeRules: z.array(z.string().min(1)),
      })
      .optional(),
    citations: z
      .array(z.object({ label: z.string().min(1), note: z.string().optional() }))
      .optional(),
  })
  .strict()
  .superRefine((pack, context) => {
    const codes = new Set<string>();
    for (const rule of pack.rules) {
      if (codes.has(rule.code)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `duplicate rule code ${rule.code}`,
        });
      }
      codes.add(rule.code);
    }
    if (!pack.rules.some((rule) => rule.phase === "post_call" || rule.phase === "stream")) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "policy pack must contain at least one post_call or stream rule",
      });
    }
    for (const code of pack.semantic?.judgeRules ?? []) {
      if (!codes.has(code)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `semantic judge rule ${code} is not defined in the pack`,
        });
      }
    }
  });

export function parsePolicyPack(input: unknown): PolicyPack {
  const parsed = PolicyPackSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
      .join("; ");
    throw new Error(`invalid policy pack: ${issues}`);
  }
  return parsed.data as PolicyPack;
}
