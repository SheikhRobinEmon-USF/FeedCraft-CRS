import { availabilityOf, catalog, defaults, demoCreatorCap, inventory, inventoryVersion, rank, seedEvents, type Policy, type Ranking } from "./rank";

export const poolQueueLength = 10;

export type PoolSpec = {
  id: string; label: string; candidate_ids: string[];
  events: typeof seedEvents; policy: Partial<Policy>;
};

export type PoolResult = PoolSpec & {
  gated: Ranking; ungated: Ranking; available: number;
  ungatedUnavailable: number; ungatedAvailable: number;
};

const unavailableIds = catalog.map((item) => item.id).filter((id) => availabilityOf(id).status === "unavailable");
const availableIds = catalog.map((item) => item.id).filter((id) => availabilityOf(id).status === "available");

// Small deterministic generator so the pools are fixed without committing 30 ID lists.
function generator(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sample(ids: string[], count: number, next: () => number) {
  const copy = [...ids];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(next() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy.slice(0, count);
}

// Each pool fixes how many available and unavailable clips it holds, so the set covers
// full queues, pools with fewer than 10 eligible clips, and pools with none.
const shapes: [available: number, unavailable: number][] = [
  [40, 12], [30, 8], [20, 6], [16, 4], [12, 12], [10, 5], [10, 0], [9, 3], [8, 12], [6, 6],
  [4, 8], [2, 10], [1, 4], [0, 12], [0, 3], [50, 10], [25, 12], [14, 2], [11, 7], [7, 1],
];

const contexts: { label: string; events: typeof seedEvents; policy: Partial<Policy> }[] = [
  { label: "cold start", events: [], policy: {} },
  { label: "seeded session", events: seedEvents, policy: {} },
  { label: "full exploration", events: seedEvents, policy: { exploration: 1 } },
  { label: "creator cap", events: [], policy: { creator_cap: demoCreatorCap } },
  { label: "Food and Travel interests", events: [], policy: { interests: ["Food", "Travel"], exploration: 0 } },
];

function buildPools(): PoolSpec[] {
  const next = generator(20270104);
  const sampled = shapes.map(([available, unavailable], index) => ({
    id: `pool-${String(index + 1).padStart(2, "0")}`,
    candidate_ids: [...sample(availableIds, available, next), ...sample(unavailableIds, unavailable, next)].sort(),
    ...contexts[index % contexts.length],
  }));
  // The last ten pools are the whole catalog or whole genres, which is how the feed freezes a pool in practice.
  const full = catalog.map((item) => item.id);
  const genrePools = ["Food", "Travel", "Sports", "Architecture", "Nature", "Art", "Culture", "Science"].map((genre, index) => ({
    id: `pool-${21 + index}`, candidate_ids: catalog.filter((item) => item.genres.includes(genre)).map((item) => item.id),
    ...contexts[index % contexts.length], label: `${genre} clips, ${contexts[index % contexts.length].label}`,
  }));
  return [
    ...sampled.map((pool) => ({ ...pool, label: `${pool.candidate_ids.length} clips, ${pool.label}` })),
    ...genrePools,
    { id: "pool-29", candidate_ids: full, ...contexts[1], label: "Full catalog, seeded session" },
    { id: "pool-30", candidate_ids: full, ...contexts[3], label: "Full catalog, creator cap" },
  ];
}

export const frozenPools = buildPools();

export function evaluatePool(pool: PoolSpec): PoolResult {
  const policy = { ...defaults, ...pool.policy, candidate_ids: pool.candidate_ids };
  const gated = rank(pool.events, policy, poolQueueLength);
  const ungated = rank(pool.events, policy, poolQueueLength, null);
  const ungatedUnavailable = ungated.items.filter((row) => availabilityOf(row.item_id).status === "unavailable").length;
  return {
    ...pool, gated, ungated, ungatedUnavailable,
    ungatedAvailable: ungated.items.length - ungatedUnavailable,
    available: pool.candidate_ids.filter((id) => availabilityOf(id).status === "available").length,
  };
}

export function summarizeGate(results: PoolResult[] = frozenPools.map(evaluatePool)) {
  const slots = results.length * poolQueueLength;
  const sum = (pick: (result: PoolResult) => number) => results.reduce((total, result) => total + pick(result), 0);
  const gatedShown = sum((result) => result.gated.items.length);
  const ungatedShown = sum((result) => result.ungated.items.length);
  const ungatedUnavailable = sum((result) => result.ungatedUnavailable);
  const gatedUnavailable = sum((result) => result.gated.items.filter((row) => availabilityOf(row.item_id).status === "unavailable").length);
  return {
    inventory_version: inventoryVersion,
    pools: results.length,
    queue_length: poolQueueLength,
    requested_slots: slots,
    gate_off: {
      shown: ungatedShown, unavailable_shown: ungatedUnavailable,
      unavailable_exposure_rate: ungatedShown ? ungatedUnavailable / ungatedShown : 0,
      eligible_fill_rate: (ungatedShown - ungatedUnavailable) / slots,
    },
    gate_on: {
      shown: gatedShown, unavailable_shown: gatedUnavailable,
      unavailable_exposure_rate: gatedShown ? gatedUnavailable / gatedShown : 0,
      eligible_fill_rate: (gatedShown - gatedUnavailable) / slots,
    },
    pools_with_unavailable_exposure: results.filter((result) => result.ungatedUnavailable > 0).length,
    short_queues: results.filter((result) => result.gated.items.length < poolQueueLength).length,
    empty_queues: results.filter((result) => !result.gated.items.length).length,
    results,
  };
}

export function unavailableClips() {
  return catalog.filter((item) => availabilityOf(item.id).status === "unavailable")
    .map((item) => ({ id: item.id, title: item.title, reason: inventory[item.id]?.reason ?? "no_record" }));
}
