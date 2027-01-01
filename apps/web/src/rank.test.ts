import { existsSync } from "node:fs";
import { runCatalogChecks } from "./catalog-checks";
import { describe, expect, it } from "vitest";
import { availabilityOf, catalog, defaults, genres, rank, seedEvents } from "./rank";
import { runCreatorExposureCheck } from "./creator-exposure";

describe("browser ranking", () => {
  it("has a deterministic cold start and additive explanations", () => {
    const result = rank([], defaults);
    expect(result.items[0].item_id).toBe("blue-hour");
    expect(result.cold_start).toBe(true);
    expect(result).toEqual(rank([], defaults));
    for (const item of result.items) {
      expect(item.score).toBeCloseTo(Object.values(item.trace).reduce((sum, score) => sum + score, 0));
    }
  });

  it("reranks the same frozen pool when exploration changes", () => {
    const low = rank(seedEvents, { ...defaults, exploration: 0 });
    const high = rank(seedEvents, { ...defaults, candidate_ids: low.candidate_ids, exploration: 1 });
    expect(low.candidate_ids).toEqual(high.candidate_ids);
    expect(low.items.map((item) => item.item_id)).not.toEqual(high.items.map((item) => item.item_id));
  });

  it("applies seen, intensity, and genre policies before ranking", () => {
    const originalIds = ["blue-hour", "night-shift", "the-ascent", "deep-listening", "flour-and-time", "wild-water"];
    const result = rank(seedEvents, { ...defaults, candidate_ids: originalIds, exclude_seen: true, intensity: 2, hidden: ["Food"] });
    expect(result.candidate_ids).toEqual(["night-shift", "wild-water"]);
    expect(result.removals).toHaveLength(catalog.length - 2);
  });

  it("keeps legacy order when the cap is off and returns a short queue when the cap binds", () => {
    const pool = ["blue-hour", "night-shift", "the-ascent"];
    const policy = { ...defaults, candidate_ids: pool };
    const baseline = rank([], policy);
    expect(rank([], { ...policy, creator_cap: null })).toEqual(baseline);
    const guarded = rank([], { ...policy, creator_cap: 1 });
    expect(guarded.candidate_ids).toEqual(baseline.candidate_ids);
    expect(guarded.items).toEqual(baseline.items.slice(0, 1));
  });

  it("reduces seeded creator concentration and measures relevance at the same cutoff", () => {
    const report = runCreatorExposureCheck();
    expect(report).toEqual(runCreatorExposureCheck());
    expect(report.baseline.item_ids).toHaveLength(report.top_k);
    expect(report.guarded.item_ids).toHaveLength(report.top_k);
    expect(new Set(report.guarded.item_ids).size).toBe(report.top_k);
    expect(report.guarded.exposures.every(({ slots }) => slots <= report.policy.creator_cap)).toBe(true);
    expect(report.guarded.concentration).toBeLessThan(report.baseline.concentration);
    expect(report.guarded.top_creator_share).toBeLessThan(report.baseline.top_creator_share);
    const discountedGain = (grades: number[]) => grades.reduce((sum, grade, index) =>
      sum + (2 ** grade - 1) / Math.log2(index + 2), 0);
    const ideal = discountedGain(Object.values(report.relevance_grades).sort((a, b) => b - a).slice(0, report.top_k));
    expect(ideal).toBeGreaterThan(0);
    const before = discountedGain(report.baseline.item_ids.map((id) => report.relevance_grades[id])) / ideal;
    const after = discountedGain(report.guarded.item_ids.map((id) => report.relevance_grades[id])) / ideal;
    expect(report.baseline.ndcg).toBeCloseTo(before);
    expect(report.guarded.ndcg).toBeCloseTo(after);
    expect(report.ndcg_change).toBeCloseTo(after - before);
  });

  it("uses the latest vote and bookmark state when replaying existing histories", () => {
    const like = { item_id: "blue-hour", event_type: "like" as const };
    const dislike = { ...like, event_type: "dislike" as const };
    const save = { ...like, event_type: "save" as const };
    const unsave = { ...like, event_type: "unsave" as const };
    const policy = { ...defaults, exclude_seen: true };
    expect(rank([like, like], policy)).toEqual(rank([like], policy));
    expect(rank([dislike, like], policy)).toEqual(rank([like], policy));
    expect(rank([like, dislike], policy)).toEqual(rank([dislike], policy));
    expect(rank([save, save, unsave], policy)).toEqual(rank([], policy));
  });

  it("promotes target genres across the expanded pool while excluding liked clips from the comparison", () => {
    const checks = runCatalogChecks();
    const available = catalog.filter((item) => availabilityOf(item.id).status === "available").length;
    expect(checks.filter((check) => check.label.endsWith("preference")).every((check) => check.candidateCount === available)).toBe(true);
    expect(checks.filter((check) => check.label.endsWith("feedback")).every((check) => check.candidateCount === available - 2)).toBe(true);
    for (const check of checks) {
      expect(check.topK).toBe(10);
      expect(check.personalizedMatches).toBeGreaterThan(check.baselineMatches);
      expect(check.sharedClips).toBeLessThan(check.topK);
    }
  });
});

it("has a complete media triplet for each clip in the 10-genre catalog", () => {
  expect(new Set(catalog.map((clip) => clip.id)).size).toBe(catalog.length);
  expect(catalog.length).toBeGreaterThanOrEqual(100);
  expect(genres).toHaveLength(10);
  for (const { id } of catalog) {
    for (const extension of ["mp4", "webp", "vtt"]) {
      expect(existsSync(new URL(`../public/demo/${id}.${extension}`, import.meta.url)), `${id}.${extension}`).toBe(true);
    }
  }
});
