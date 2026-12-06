import { describe, expect, it } from "vitest";
import { runBenchmark } from "@/cli/benchmark";

describe("load benchmark", () => {
  it("audits 2,000 synthetic calls with zero invariant violations", async () => {
    const result = await runBenchmark({
      calls: 2_000,
      workers: 1,
      seed: 123,
      out: "benchmarks/results/test-load.json",
      quiet: true,
    });
    expect(result.calls).toBe(2_000);
    expect(result.invariantViolations).toBe(0);
    expect(result.ungrounded).toBe(0);
    expect(result.duplicateIngest).toBe(0);
    expect(result.p99Ms).toBeLessThanOrEqual(100);
    expect(result.callsPerSec).toBeGreaterThan(100);
    expect(result.deterministicFindings).toBeGreaterThan(0);
    expect(result.invariants?.ok).toBe(true);
  });

  it("works through the worker pool path or falls back cleanly", async () => {
    const result = await runBenchmark({
      calls: 500,
      workers: 2,
      seed: 321,
      out: "benchmarks/results/test-load-workers.json",
      quiet: true,
    });
    expect(result.calls).toBe(500);
    expect(result.workers).toBeGreaterThanOrEqual(1);
    expect(result.invariantViolations).toBe(0);
    expect(result.ungrounded).toBe(0);
  });
});
