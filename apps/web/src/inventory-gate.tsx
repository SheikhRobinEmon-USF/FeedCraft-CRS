"use client";

import { poolQueueLength, summarizeGate, unavailableClips } from "./inventory-checks";
import { catalog, unavailableLabels } from "./rank";

export const inventoryGate = summarizeGate();
const clips = unavailableClips();
const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

export function inventoryGateExport() {
  const { results, ...summary } = inventoryGate;
  return {
    ...summary,
    unavailable_clips: clips,
    pools: results.map((result) => ({
      id: result.id, label: result.label, candidate_ids: result.candidate_ids, policy: result.policy,
      events: result.events.length, available_in_pool: result.available,
      gate_off: result.ungated.items.map((row) => row.item_id),
      gate_on: result.gated.items.map((row) => row.item_id),
    })),
  };
}

export function InventoryGate() {
  const { gate_off: off, gate_on: on, pools, requested_slots, short_queues, empty_queues, pools_with_unavailable_exposure, results, inventory_version } = inventoryGate;
  return <section className="panel settings" aria-labelledby="inventory-gate-title">
    <h2 id="inventory-gate-title">Inventory Availability Gate</h2>
    <p>Clips marked unavailable in the inventory feed are removed before scoring, so they cannot take a queue slot.
      The feed ({inventory_version}) lists {catalog.length - clips.length} available and {clips.length} unavailable clips.
      A clip with no record is treated as unavailable.</p>
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Availability gate results"><table>
      <caption>{pools} frozen candidate pools, top {poolQueueLength} each, {requested_slots} requested slots</caption>
      <thead><tr><th scope="col">Metric</th><th scope="col">Gate off</th><th scope="col">Gate on</th></tr></thead>
      <tbody>
        <tr><th scope="row">Clips queued</th><td>{off.shown}</td><td>{on.shown}</td></tr>
        <tr><th scope="row">Unavailable clips queued</th><td>{off.unavailable_shown}</td><td>{on.unavailable_shown}</td></tr>
        <tr><th scope="row">Unavailable exposure rate</th><td>{percent(off.unavailable_exposure_rate)}</td><td>{percent(on.unavailable_exposure_rate)}</td></tr>
        <tr><th scope="row">Eligible fill rate</th><td>{percent(off.eligible_fill_rate)}</td><td>{percent(on.eligible_fill_rate)}</td></tr>
      </tbody>
    </table></div>
    <p>Without the gate, {pools_with_unavailable_exposure} of {pools} pools queue at least one unavailable clip. With it, those
      slots go to the next available clips. {short_queues} pools hold fewer than {poolQueueLength} eligible clips and return a shorter
      queue instead of padding it, {empty_queues} of them empty.</p>
    <p className="micro">Exposure rate is unavailable clips over clips queued. Fill rate is available clips queued over requested slots.
      The pools are deliberately weighted toward unavailable clips, so these rates describe the test set, not the live feed.</p>
    <details className="genre-details"><summary>See pools</summary>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Results by pool"><table className="fit-table">
        <thead><tr><th scope="col">Pool</th><th scope="col">Available</th><th scope="col">Gate off</th><th scope="col">Gate on</th></tr></thead>
        <tbody>{results.map((result) => <tr key={result.id}>
          <th scope="row">{result.label}</th><td>{result.available} of {result.candidate_ids.length}</td>
          <td>{result.ungated.items.length} queued, {result.ungatedUnavailable} unavailable</td>
          <td>{result.gated.items.length} queued</td>
        </tr>)}</tbody>
      </table></div>
    </details>
    <details className="genre-details"><summary>See unavailable clips</summary>
      <ul className="trace-list">{clips.map((clip) => <li key={clip.id}>{clip.title}<span>{unavailableLabels[clip.reason]}</span></li>)}</ul>
    </details>
  </section>;
}
