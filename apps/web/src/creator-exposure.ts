import { defaults, demoCreatorCap, items, rank, seedEvents, type Ranking } from "./rank";

const topK = 10;
const discountedGain = (grade: number, index: number) => (2 ** grade - 1) / Math.log2(index + 2);

function summarize(ranking: Ranking, grades: Record<string, number>, idealGain: number) {
  const counts = new Map<string, number>();
  let gain = 0;
  for (const [index, row] of ranking.items.entries()) {
    const creator = items[row.item_id].creator_id;
    counts.set(creator, (counts.get(creator) ?? 0) + 1);
    gain += discountedGain(grades[row.item_id], index);
  }
  const exposures = [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([creator_id, slots]) =>
    ({ creator_id, slots, share: slots / ranking.items.length }));
  return {
    item_ids: ranking.items.map((row) => row.item_id),
    exposures,
    concentration: exposures.reduce((sum, { share }) => sum + share ** 2, 0),
    top_creator_share: Math.max(0, ...exposures.map(({ share }) => share)),
    ndcg: idealGain ? gain / idealGain : null,
  };
}

export function runCreatorExposureCheck() {
  const baseline = rank(seedEvents, defaults, topK);
  const policy = { ...defaults, candidate_ids: baseline.candidate_ids, creator_cap: demoCreatorCap };
  const guarded = rank(seedEvents, policy, topK);
  const preferred = new Set(seedEvents
    .filter(({ event_type }) => event_type === "like" || event_type === "finish")
    .flatMap(({ item_id }) => items[item_id].genres));
  const grades = Object.fromEntries(baseline.candidate_ids.map((id) =>
    [id, items[id].genres.filter((genre) => preferred.has(genre)).length]));
  const idealGain = Object.values(grades).sort((a, b) => b - a).slice(0, topK)
    .reduce((sum, grade, index) => sum + discountedGain(grade, index), 0);
  const before = summarize(baseline, grades, idealGain);
  const after = summarize(guarded, grades, idealGain);
  return {
    source: "seeded fictional creator exposure",
    top_k: topK,
    policy,
    events: seedEvents,
    relevance_grades: grades,
    baseline: before,
    guarded: after,
    concentration_change: after.concentration - before.concentration,
    ndcg_change: before.ndcg === null || after.ndcg === null ? null : after.ndcg - before.ndcg,
  };
}
