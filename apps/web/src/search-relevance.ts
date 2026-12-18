import fixture from "../../../fixtures/search_relevance.json";
import { rankFieldedClips, searchCatalog, type FieldedSearchOptions } from "./catalog-search";

export const cutoff = 10;
export const hitCutoff = 5;
export const intents = ["exact_title", "topic", "ambiguous", "unmatched"] as const;
export type Intent = typeof intents[number];
export const intentLabels: Record<Intent, string> = {
  exact_title: "Exact title", topic: "Topic", ambiguous: "Ambiguous vocabulary", unmatched: "Unmatched",
};
export type JudgedQuery = { id: string; intent: Intent; query: string; judgments: Record<string, number> };
export const relevanceSet = fixture as Omit<typeof fixture, "queries"> & { queries: JudgedQuery[] };
export const relevantGrade = relevanceSet.relevant_grade;

/** A ranker returns clip IDs in rank order. Only the first ten count toward the scorecard. */
export type SearchRanker = (query: string) => string[];
export type SearchPolicy = { kind: "exact" } | { kind: "fielded"; options: FieldedSearchOptions };

export const currentPolicy: SearchPolicy = { kind: "exact" };
/**
 * Candidate v1 was fixed before any ranker was scored on the relevance set: the related-search field
 * priorities plus a title phrase bonus. Changes made after viewing scorecard results are exploratory.
 */
export const candidateDefaults: SearchPolicy = {
  kind: "fielded",
  options: { weights: { title: 3, genres: 2, description: 1 }, match: "all", synonyms: true, phraseBonus: 2 },
};

export function rankerFor(policy: SearchPolicy): SearchRanker {
  if (policy.kind === "exact") return (query) => searchCatalog(query, "").map((clip) => clip.id);
  return (query) => rankFieldedClips(query, "", policy.options).map(({ clip }) => clip.id);
}

export function describePolicy(policy: SearchPolicy): string {
  if (policy.kind === "exact") return "Exact phrase filter in catalog order (live catalog search)";
  const { weights, match, synonyms, phraseBonus } = policy.options;
  return `Fielded scoring: title ${weights.title}, genre ${weights.genres}, description ${weights.description}, ` +
    `${match === "all" ? "every token required" : "any token"}, synonyms ${synonyms ? "on" : "off"}, title phrase bonus ${phraseBonus}`;
}

const gain = (grade: number, index: number) => (2 ** grade - 1) / Math.log2(index + 2);
const grade = (judgments: Record<string, number>, id: string) => Object.hasOwn(judgments, id) ? judgments[id] : undefined;

export type QueryResult = {
  id: string; intent: Intent; query: string; answerable: boolean;
  /** Every returned clip ID, in rank order. */
  returned: string[];
  /** The first ten returned clip IDs with their labels; null means the clip is unjudged. */
  top: { id: string; grade: number | null }[];
  reciprocal_rank: number | null; ndcg: number | null; hit_at_5: boolean | null;
  judged_irrelevant: number; unjudged: number;
};

export function scoreQuery(entry: JudgedQuery, ranker: SearchRanker): QueryResult {
  const returned = ranker(entry.query);
  const top = returned.slice(0, cutoff).map((id) => ({ id, grade: grade(entry.judgments, id) ?? null }));
  const grades = Object.values(entry.judgments);
  const answerable = grades.some((value) => value >= relevantGrade);
  const judged_irrelevant = top.filter((row) => row.grade === 0).length;
  const unjudged = top.filter((row) => row.grade === null).length;
  if (!answerable) {
    return { id: entry.id, intent: entry.intent, query: entry.query, answerable, returned, top,
      reciprocal_rank: null, ndcg: null, hit_at_5: null, judged_irrelevant, unjudged };
  }
  const first = top.findIndex((row) => (row.grade ?? 0) >= relevantGrade);
  const ideal = grades.toSorted((a, b) => b - a).slice(0, cutoff).reduce((sum, value, index) => sum + gain(value, index), 0);
  const actual = top.reduce((sum, row, index) => sum + gain(row.grade ?? 0, index), 0);
  return { id: entry.id, intent: entry.intent, query: entry.query, answerable, returned, top,
    reciprocal_rank: first === -1 ? 0 : 1 / (first + 1),
    ndcg: actual / ideal,
    hit_at_5: first !== -1 && first < hitCutoff,
    judged_irrelevant, unjudged };
}

const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

export function summarizeResults(results: QueryResult[]) {
  const answerable = results.filter((row) => row.answerable);
  const unmatched = results.filter((row) => !row.answerable);
  return {
    queries: results.length,
    answerable_queries: answerable.length,
    unmatched_queries: unmatched.length,
    mrr: mean(answerable.map((row) => row.reciprocal_rank!)),
    ndcg: mean(answerable.map((row) => row.ndcg!)),
    hit_rate_at_5: mean(answerable.map((row) => row.hit_at_5 ? 1 : 0)),
    answerable_empty: answerable.filter((row) => !row.returned.length).length,
    unmatched_correctly_empty: unmatched.filter((row) => !row.returned.length).length,
    unmatched_results_returned: unmatched.reduce((sum, row) => sum + row.returned.length, 0),
    judged_irrelevant_in_top: answerable.reduce((sum, row) => sum + row.judged_irrelevant, 0),
    unjudged_in_top: answerable.reduce((sum, row) => sum + row.unjudged, 0),
  };
}
export type Summary = ReturnType<typeof summarizeResults>;

export type Change = "improved" | "regressed" | "unchanged";
const tolerance = 1e-9;

/** Answerable queries compare nDCG@10. Unmatched queries compare how many clips were returned (fewer is better). */
export function compareQuery(current: QueryResult, candidate: QueryResult): Change {
  const delta = current.answerable ? candidate.ndcg! - current.ndcg!
    : current.returned.length - candidate.returned.length;
  return delta > tolerance ? "improved" : delta < -tolerance ? "regressed" : "unchanged";
}

export function runScorecard(current: SearchPolicy, candidate: SearchPolicy, queries = relevanceSet.queries) {
  const currentRanker = rankerFor(current);
  const candidateRanker = rankerFor(candidate);
  const rows = queries.map((entry) => {
    const before = scoreQuery(entry, currentRanker);
    const after = scoreQuery(entry, candidateRanker);
    const order_changed = before.top.map((row) => row.id).join() !== after.top.map((row) => row.id).join();
    return { current: before, candidate: after, change: compareQuery(before, after), order_changed };
  });
  const byIntent = Object.fromEntries(intents.map((intent) => {
    const subset = rows.filter((row) => row.current.intent === intent);
    return [intent, {
      queries: subset.length,
      current: summarizeResults(subset.map((row) => row.current)),
      candidate: summarizeResults(subset.map((row) => row.candidate)),
    }];
  })) as Record<Intent, { queries: number; current: Summary; candidate: Summary }>;
  const count = (change: Change) => rows.filter((row) => row.change === change).length;
  return {
    source: "frozen author-labeled fictional catalog queries",
    relevance_set: relevanceSet.version,
    queries_sha256: relevanceSet.queries_sha256,
    cutoff, hit_cutoff: hitCutoff, relevant_grade: relevantGrade,
    policies: { current: { ...current, description: describePolicy(current) },
      candidate: { ...candidate, description: describePolicy(candidate) } },
    current: summarizeResults(rows.map((row) => row.current)),
    candidate: summarizeResults(rows.map((row) => row.candidate)),
    by_intent: byIntent,
    changes: { improved: count("improved"), regressed: count("regressed"), unchanged: count("unchanged"),
      order_changed: rows.filter((row) => row.order_changed).length },
    rows,
  };
}
export type Scorecard = ReturnType<typeof runScorecard>;
