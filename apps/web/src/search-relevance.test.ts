import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { searchCatalog } from "./catalog-search";
import { items } from "./rank";
import {
  candidateDefaults, currentPolicy, rankerFor, relevanceSet, runScorecard, scoreQuery, summarizeResults,
  type JudgedQuery, type SearchPolicy, type SearchRanker,
} from "./search-relevance";

const queries = relevanceSet.queries;
const byId = (id: string) => queries.find((entry) => entry.id === id)!;
const fixed = (ids: string[]): SearchRanker => () => ids;

describe("frozen search relevance set", () => {
  it("pins 30 labeled queries across four intents and matches its recorded fingerprint", () => {
    expect(queries).toHaveLength(30);
    expect(new Set(queries.map((entry) => entry.id)).size).toBe(30);
    expect(new Set(queries.map((entry) => entry.query)).size).toBe(30);
    const counts = Object.fromEntries(["exact_title", "topic", "ambiguous", "unmatched"].map((intent) =>
      [intent, queries.filter((entry) => entry.intent === intent).length]));
    expect(counts).toEqual({ exact_title: 8, topic: 9, ambiguous: 7, unmatched: 6 });
    const fingerprint = createHash("sha256").update(JSON.stringify(queries)).digest("hex");
    expect(fingerprint, "Labels changed: bump the relevance set version and record a new fingerprint").toBe(relevanceSet.queries_sha256);
  });

  it("labels only real clips with whole grades from 0 to 3", () => {
    for (const entry of queries) {
      for (const [id, grade] of Object.entries(entry.judgments)) {
        expect(items[id], `${entry.id} labels unknown clip ${id}`).toBeDefined();
        expect([0, 1, 2, 3]).toContain(grade);
      }
    }
  });

  it("gives every answerable intent a relevant clip and keeps unmatched queries genuinely unmatched", () => {
    for (const entry of queries) {
      const relevant = Object.values(entry.judgments).filter((grade) => grade >= relevanceSet.relevant_grade);
      if (entry.intent === "unmatched") {
        expect(Object.values(entry.judgments).every((grade) => grade === 0), entry.id).toBe(true);
        expect(searchCatalog(entry.query, ""), entry.query).toEqual([]);
      } else {
        expect(relevant.length, entry.id).toBeGreaterThan(0);
      }
    }
    for (const entry of queries.filter((query) => query.intent === "exact_title")) {
      const [target] = Object.entries(entry.judgments).find(([, grade]) => grade === 3)!;
      expect(items[target].title.toLowerCase()).toBe(entry.query);
    }
  });
});

describe("search relevance scorecard", () => {
  it("returns identical metrics and no query changes for identical policies", () => {
    for (const policy of [currentPolicy, candidateDefaults]) {
      const scorecard = runScorecard(policy, policy);
      expect(scorecard.candidate).toEqual(scorecard.current);
      expect(scorecard.changes).toEqual({ improved: 0, regressed: 0, unchanged: 30, order_changed: 0 });
    }
  });

  it("lowers MRR and nDCG when the only relevant clip moves down", () => {
    const entry = byId("title-01");
    expect(Object.values(entry.judgments).filter((grade) => grade > 0)).toHaveLength(1);
    const others = ["blue-hour", "night-shift", "the-ascent", "deep-listening"];
    const first = scoreQuery(entry, fixed(["copper-traces", ...others]));
    const fifth = scoreQuery(entry, fixed([...others, "copper-traces"]));
    const tenOthers = [...others, "wild-water", "northern-current", "the-fold", "first-pour", "last-ferry", "switchback"];
    const outside = scoreQuery(entry, fixed([...tenOthers, "copper-traces"]));
    expect(first.reciprocal_rank).toBe(1);
    expect(fifth.reciprocal_rank).toBeCloseTo(0.2);
    expect(fifth.ndcg!).toBeLessThan(first.ndcg!);
    expect(fifth.hit_at_5).toBe(true);
    expect(outside.top).toHaveLength(10);
    expect(outside.reciprocal_rank).toBe(0);
    expect(outside.hit_at_5).toBe(false);
  });

  it("counts unjudged clips, empty answers, and false positives separately", () => {
    const answerable = byId("topic-02");
    const unjudged = scoreQuery(answerable, fixed(["blue-hour", "night-shift", "the-green-roast"]));
    expect(unjudged).toMatchObject({ unjudged: 2, judged_irrelevant: 0, reciprocal_rank: 1 / 3 });
    const empty = scoreQuery(answerable, fixed([]));
    expect(empty).toMatchObject({ reciprocal_rank: 0, ndcg: 0, hit_at_5: false, unjudged: 0 });

    const unmatched = byId("unmatched-02");
    const trap = scoreQuery(unmatched, fixed(["market-colors", "blue-hour"]));
    expect(trap).toMatchObject({ answerable: false, ndcg: null, reciprocal_rank: null, judged_irrelevant: 1, unjudged: 1 });

    const summary = summarizeResults([unjudged, empty, trap, scoreQuery(byId("unmatched-01"), fixed([]))]);
    expect(summary).toMatchObject({
      answerable_queries: 2, unmatched_queries: 2, answerable_empty: 1,
      unmatched_correctly_empty: 1, unmatched_results_returned: 2,
      unjudged_in_top: 2, judged_irrelevant_in_top: 0, mrr: (1 / 3) / 2,
    });
  });

  it("flags a query regression when a candidate returns clips for an unmatched query", () => {
    const anyWord: SearchPolicy = { kind: "fielded", options: { ...(candidateDefaults as Extract<SearchPolicy, { kind: "fielded" }>).options, match: "any" } };
    const scorecard = runScorecard(currentPolicy, anyWord);
    const market = scorecard.rows.find((row) => row.current.id === "unmatched-02")!;
    expect(market.candidate.returned.length).toBeGreaterThan(0);
    expect(market.change).toBe("regressed");
    expect(scorecard.candidate.unmatched_correctly_empty).toBeLessThan(scorecard.current.unmatched_correctly_empty);
  });

  it("reproduces all 30 query outputs and the recorded candidate v1 comparison", () => {
    const first = runScorecard(currentPolicy, candidateDefaults);
    const second = runScorecard(currentPolicy, candidateDefaults);
    expect(second).toEqual(first);
    for (const policy of [currentPolicy, candidateDefaults]) {
      const ranker = rankerFor(policy);
      for (const entry of queries as JudgedQuery[]) expect(ranker(entry.query)).toEqual(ranker(entry.query));
    }
    expect(first.current).toMatchObject({ answerable_queries: 24, answerable_empty: 5, unmatched_correctly_empty: 6, judged_irrelevant_in_top: 4, unjudged_in_top: 0 });
    expect(first.candidate).toMatchObject({ answerable_queries: 24, answerable_empty: 4, unmatched_correctly_empty: 6, judged_irrelevant_in_top: 0, unjudged_in_top: 0 });
    expect(first.current.mrr).toBeCloseTo(0.743, 3);
    expect(first.candidate.mrr).toBeCloseTo(0.833, 3);
    expect(first.current.ndcg).toBeCloseTo(0.741, 3);
    expect(first.candidate.ndcg).toBeCloseTo(0.772, 3);
    expect(first.current.hit_rate_at_5).toBeCloseTo(19 / 24);
    expect(first.candidate.hit_rate_at_5).toBeCloseTo(20 / 24);
    expect(first.changes).toEqual({ improved: 4, regressed: 2, unchanged: 24, order_changed: 8 });
    expect(first.rows.filter((row) => row.change === "regressed").map((row) => row.current.query)).toEqual(["bicycle", "lap"]);
  });
});
