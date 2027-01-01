import { describe, expect, it } from "vitest";
import { evaluatePool, frozenPools, poolQueueLength, summarizeGate, unavailableClips } from "./inventory-checks";
import { availabilityOf, catalog, defaults, inventory, rank } from "./rank";

const unavailable = new Set(unavailableClips().map((clip) => clip.id));

describe("inventory availability gate", () => {
  it("reads a feed record for every catalog clip", () => {
    expect(Object.keys(inventory).sort()).toEqual(catalog.map((item) => item.id).sort());
    expect(unavailable.size).toBe(12);
  });

  it("uses 30 distinct frozen pools that include short and empty eligible inventory", () => {
    expect(frozenPools).toHaveLength(30);
    expect(new Set(frozenPools.map((pool) => pool.id)).size).toBe(30);
    const results = frozenPools.map(evaluatePool);
    expect(results.filter((result) => result.available < poolQueueLength).length).toBeGreaterThanOrEqual(8);
    expect(results.filter((result) => result.available === 0)).toHaveLength(2);
    expect(results.filter((result) => result.ungatedUnavailable > 0).length).toBeGreaterThanOrEqual(15);
  });

  it.each(frozenPools.map((pool) => [pool.id, pool] as const))("%s never queues an unavailable clip", (_id, pool) => {
    const result = evaluatePool(pool);
    const queued = result.gated.items.map((row) => row.item_id);
    expect(queued.filter((id) => unavailable.has(id))).toEqual([]);
    expect(result.gated.candidate_ids.filter((id) => unavailable.has(id))).toEqual([]);
    expect(queued.every((id) => pool.candidate_ids.includes(id))).toBe(true);
    if (!pool.policy.creator_cap) {
      // With no cap, the queue is shorter only when the pool runs out of available clips.
      expect(queued).toHaveLength(Math.min(poolQueueLength, result.gated.candidate_ids.length));
    }
    const gatedRemovals = result.gated.removals.filter((removal) => removal.reason === "unavailable").map((removal) => removal.item_id);
    expect(gatedRemovals.sort()).toEqual([...unavailable].sort());
  });

  it("matches the ungated ranking when a pool holds no unavailable clips", () => {
    const pool = frozenPools.find((entry) => entry.candidate_ids.every((id) => !unavailable.has(id)))!;
    const result = evaluatePool(pool);
    expect(result.gated.items).toEqual(result.ungated.items);
  });

  it("blocks clips with no feed record", () => {
    const partial = { ...inventory };
    delete partial["blue-hour"];
    expect(availabilityOf("blue-hour", partial)).toEqual({ status: "unavailable", reason: "no_record" });
    const ranking = rank([], defaults, 6, partial);
    expect(ranking.items.map((row) => row.item_id)).not.toContain("blue-hour");
    expect(ranking.removals).toContainEqual({ item_id: "blue-hour", reason: "unavailable", detail: "no_record" });
  });

  it("keeps unavailable clips out even when a frozen pool lists them", () => {
    const ranking = rank([], { ...defaults, candidate_ids: [...unavailable] }, 10);
    expect(ranking.items).toEqual([]);
    expect(ranking.candidate_ids).toEqual([]);
  });

  it("records the pool summary", () => {
    const summary = summarizeGate();
    expect(summary.gate_on.unavailable_shown).toBe(0);
    expect({
      off: [summary.gate_off.shown, summary.gate_off.unavailable_shown],
      on: [summary.gate_on.shown, summary.gate_on.unavailable_shown],
      exposed: summary.pools_with_unavailable_exposure, short: summary.short_queues, empty: summary.empty_queues,
    }).toMatchInlineSnapshot(`
      {
        "empty": 2,
        "exposed": 27,
        "off": [
          285,
          96,
        ],
        "on": [
          243,
          0,
        ],
        "short": 11,
      }
    `);
  });
});
