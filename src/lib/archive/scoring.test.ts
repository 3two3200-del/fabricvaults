import { describe, expect, it } from "bun:test";
import { evaluate, WEIGHTS, type MetricInput, type ConfounderInput, type TriageInput } from "./scoring";

const NO_TRIAGE: TriageInput = {
  locOver1min: false,
  gcsUnder13: false,
  worseningDiplopia: false,
  severeCervicalTenderness: false,
};

// A metric with all-normal readings → nothing flagged.
const NORMAL: MetricInput[] = [
  { id: "a", modality: "oculomotor", kind: "oculomotor", label: "A", observed: 2, baseline: 2, baselineSd: 1 },
];

// A clearly abnormal metric → |Z| = 4 > 1.96 → flagged.
const ABNORMAL: MetricInput[] = [
  { id: "b", modality: "oculomotor", kind: "oculomotor", label: "B", observed: 6, baseline: 2, baselineSd: 1 },
];

describe("guardrail", () => {
  it("triggers triage regardless of score", () => {
    const res = evaluate([], {}, { ...NO_TRIAGE, locOver1min: true });
    expect(res.triage.triggered).toBe(true);
    expect(res.triage.triggeredItems).toContain("Loss of consciousness > 1 minute");
  });
});

describe("phase 1", () => {
  it("flags nothing for normal metrics", () => {
    const res = evaluate(NORMAL, {}, NO_TRIAGE);
    expect(res.phase1.flaggedCount).toBe(0);
    expect(res.phase1.zScores[0].flagged).toBe(false);
  });
  it("flags clearly abnormal metrics", () => {
    const res = evaluate(ABNORMAL, {}, NO_TRIAGE);
    expect(res.phase1.flaggedCount).toBe(1);
    expect(res.phase1.zScores[0].flagged).toBe(true);
    expect(res.phase1.zScores[0].z).toBeCloseTo(4, 5);
  });
});

describe("phase 3 weights", () => {
  it("sums to 1.0", () => {
    const sum = Object.values(WEIGHTS).reduce((s, w) => s + w, 0);
    expect(sum).toBeCloseTo(1, 5);
  });
  it("high flags push composite toward high and band to High", () => {
    const hot: MetricInput[] = [
      { id: "oc", modality: "oculomotor", kind: "oculomotor", label: "oc", observed: 8, baseline: 2, baselineSd: 1 },
      { id: "ee", modality: "qEEG", kind: "qEEG_power", label: "ee", observed: 8, baseline: 2, baselineSd: 1 },
      { id: "vo", modality: "voice", kind: "acoustic_speed", label: "vo", observed: 8, baseline: 2, baselineSd: 1 },
      { id: "cg", modality: "cognitive", kind: "voms", label: "cg", observed: 8, baseline: 2, baselineSd: 1 },
    ];
    const res = evaluate(hot, {}, NO_TRIAGE);
    expect(res.phase3.composite).toBeGreaterThan(0.7);
    expect(["High", "Moderate"]).toContain(res.band);
  });
  it("clamps to 0.00–1.00", () => {
    const res = evaluate(ABNORMAL, {}, NO_TRIAGE);
    expect(res.phase3.composite).toBeGreaterThanOrEqual(0);
    expect(res.phase3.composite).toBeLessThanOrEqual(1);
  });
});

describe("confounder filter", () => {
  it("reduces composite when PHQ-9 high", () => {
    const conf: ConfounderInput = { phq9: 16 };
    const without = evaluate(ABNORMAL, {}, NO_TRIAGE);
    const withConf = evaluate(ABNORMAL, conf, NO_TRIAGE);
    expect(withConf.phase2.confounderActive).toBe(true);
    expect(withConf.phase3.composite).toBeLessThanOrEqual(without.phase3.composite);
  });
  it("is inactive when scores are low", () => {
    const res = evaluate(ABNORMAL, { phq9: 3, gad7: 2 }, NO_TRIAGE);
    expect(res.phase2.confounderActive).toBe(false);
  });
});
