"use client";

import { Download, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { items } from "./rank";
import type { FieldedSearchOptions } from "./catalog-search";
import {
  candidateDefaults, currentPolicy, cutoff, describePolicy, hitCutoff, intentLabels, intents, relevanceSet,
  relevantGrade, runScorecard, type Change, type Intent, type QueryResult, type Scorecard, type SearchPolicy,
} from "./search-relevance";

const defaultOptions = (candidateDefaults as Extract<SearchPolicy, { kind: "fielded" }>).options;
const score = (value: number | null) => value === null ? "n/a" : value.toFixed(3);
const changeLabels: Record<Change, string> = { improved: "Improved", regressed: "Regressed", unchanged: "Unchanged" };
type Filter = "all" | Change | "order" | Intent;

type MetricRow = { key: keyof Scorecard["current"]; label: string; higherIsBetter: boolean; ratio?: boolean; of?: "answerable_queries" | "unmatched_queries" };
const metricRows: MetricRow[] = [
  { key: "mrr", label: `MRR@${cutoff}`, higherIsBetter: true, ratio: true },
  { key: "ndcg", label: `Graded nDCG@${cutoff}`, higherIsBetter: true, ratio: true },
  { key: "hit_rate_at_5", label: `Top-${hitCutoff} hit rate`, higherIsBetter: true, ratio: true },
  { key: "answerable_empty", label: "Answerable queries with no results", higherIsBetter: false, of: "answerable_queries" },
  { key: "unmatched_correctly_empty", label: "Unmatched queries left empty", higherIsBetter: true, of: "unmatched_queries" },
  { key: "unmatched_results_returned", label: "Clips returned for unmatched queries", higherIsBetter: false },
  { key: "judged_irrelevant_in_top", label: `Judged non-relevant clips in top ${cutoff}`, higherIsBetter: false },
  { key: "unjudged_in_top", label: `Unjudged clips in top ${cutoff}`, higherIsBetter: false },
];

function difference(row: MetricRow, before: number | null, after: number | null) {
  if (before === null || after === null) return "n/a";
  const delta = after - before;
  if (Math.abs(delta) < 1e-9) return "No change";
  const signed = row.ratio ? `${delta > 0 ? "+" : ""}${delta.toFixed(3)}` : `${delta > 0 ? "+" : ""}${delta}`;
  return `${signed} (${(delta > 0) === row.higherIsBetter ? "better" : "worse"})`;
}

function gradeLabel(grade: number | null) {
  if (grade === null) return "Unjudged";
  return grade === 0 ? "Not relevant" : `Grade ${grade}`;
}

function movement(id: string, index: number, other: QueryResult) {
  const previous = other.top.findIndex((row) => row.id === id);
  if (previous === -1) return `New in top ${cutoff}`;
  if (previous === index) return "Same rank";
  return previous > index ? `Up ${previous - index}` : `Down ${index - previous}`;
}

function RankedList({ title, result, other, compare }: { title: string; result: QueryResult; other: QueryResult; compare: boolean }) {
  return <div>
    <h3>{title} <small>{result.returned.length} {result.returned.length === 1 ? "result" : "results"}</small></h3>
    {result.top.length ? <ol className="trace-list relevance-list">
      {result.top.map((row, index) => <li key={row.id}>
        <span className="relevance-title">#{index + 1} {items[row.id].title}</span>
        <span className="relevance-tags">
          <b className={`grade-tag ${row.grade === null ? "unjudged" : `grade-${row.grade}`}`}>{gradeLabel(row.grade)}</b>
          {compare && <small>{movement(row.id, index, other)}</small>}
        </span>
      </li>)}
    </ol> : <p className="micro">No results.</p>}
  </div>;
}

function QueryDetail({ row }: { row: Scorecard["rows"][number] }) {
  const { current, candidate } = row;
  const entry = relevanceSet.queries.find((query) => query.id === current.id)!;
  const shown = new Set([...current.top, ...candidate.top].map((item) => item.id));
  const missing = Object.entries(entry.judgments).filter(([id, grade]) => grade > 0 && !shown.has(id));
  const dropped = current.top.filter((item) => !candidate.top.some((next) => next.id === item.id));
  return <section className="panel settings" aria-labelledby="query-detail-title">
    <h2 id="query-detail-title">Query “{current.query}” <small>{intentLabels[current.intent]}</small></h2>
    <p>{current.answerable
      ? `nDCG@${cutoff} ${score(current.ndcg)} to ${score(candidate.ndcg)}. Reciprocal rank ${score(current.reciprocal_rank)} to ${score(candidate.reciprocal_rank)}. ${changeLabels[row.change]}.`
      : `No clip in the catalog is labeled relevant. Results returned: ${current.returned.length} for current, ${candidate.returned.length} for candidate. ${changeLabels[row.change]}.`}</p>
    <div className="config-grid">
      <RankedList title="Current" result={current} other={candidate} compare={false} />
      <RankedList title="Candidate" result={candidate} other={current} compare />
    </div>
    {dropped.length > 0 && <p className="micro">Dropped from the candidate top {cutoff}: {dropped.map((item) => `${items[item.id].title} (${gradeLabel(item.grade)})`).join(", ")}.</p>}
    {missing.length > 0 && <p className="micro">Labeled clips neither ranker placed in the top {cutoff}: {missing.map(([id, grade]) => `${items[id].title} (Grade ${grade})`).join(", ")}.</p>}
  </section>;
}

export function SearchScorecard() {
  const [kind, setKind] = useState<SearchPolicy["kind"]>("fielded");
  const [options, setOptions] = useState<FieldedSearchOptions>(defaultOptions);
  const [filter, setFilter] = useState<Filter>("all");
  const candidate: SearchPolicy = useMemo(() => kind === "exact" ? currentPolicy : { kind, options }, [kind, options]);
  const scorecard = useMemo(() => runScorecard(currentPolicy, candidate), [candidate]);
  const [selected, setSelected] = useState(() => scorecard.rows.find((row) => row.change === "regressed")?.current.id ?? scorecard.rows[0].current.id);
  const modified = kind !== "fielded" || JSON.stringify(options) !== JSON.stringify(defaultOptions);
  const rows = scorecard.rows.filter((row) => filter === "all" ? true : filter === "order" ? row.order_changed
    : (intents as readonly string[]).includes(filter) ? row.current.intent === filter : row.change === filter);
  const detail = scorecard.rows.find((row) => row.current.id === selected) ?? scorecard.rows[0];
  const setWeight = (field: keyof FieldedSearchOptions["weights"], value: number) =>
    setOptions((previous) => ({ ...previous, weights: { ...previous.weights, [field]: value } }));

  function exportScorecard() {
    const blob = new Blob([JSON.stringify(scorecard, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "feedcraft-search-scorecard.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const sliders: [keyof FieldedSearchOptions["weights"], string][] = [["title", "Title weight"], ["genres", "Genre weight"], ["description", "Description weight"]];
  return <div className="lab-grid">
    <section className="panel settings model-head">
      <div><p className="eyebrow accent">FROZEN RELEVANCE SET</p><h2>Catalog search relevance <small>{relevanceSet.version}</small></h2>
        <p>Both rankers answer the same {scorecard.current.queries} pinned queries: {intents.map((intent) =>
          `${scorecard.by_intent[intent].queries} ${intentLabels[intent].toLowerCase()}`).join(", ")}. Current is the live catalog search. Labels were written before any ranker was scored and are checked against a recorded fingerprint.</p></div>
    </section>

    <section className="panel settings" aria-labelledby="candidate-title">
      <div className="lab-panel-head"><h2 id="candidate-title">Candidate ranker</h2>
        <label>Ranking method <select value={kind} onChange={(event) => setKind(event.target.value as SearchPolicy["kind"])}>
          <option value="fielded">Fielded scoring</option><option value="exact">Same as current (exact phrase)</option>
        </select></label></div>
      <p>{describePolicy(candidate)}.</p>
      {kind === "fielded" && <>
        <div className="slider-grid">
          {sliders.map(([field, label]) => <label key={field}>{label} <output>{options.weights[field]}</output>
            <input type="range" min="0" max="3" step="0.5" value={options.weights[field]} onChange={(event) => setWeight(field, Number(event.target.value))} /></label>)}
          <label>Title phrase bonus <output>{options.phraseBonus}</output>
            <input type="range" min="0" max="4" step="0.5" value={options.phraseBonus} onChange={(event) => setOptions({ ...options, phraseBonus: Number(event.target.value) })} /></label>
        </div>
        <div className="config-grid">
          <label>Token matching <select value={options.match} onChange={(event) => setOptions({ ...options, match: event.target.value as FieldedSearchOptions["match"] })}>
            <option value="all">Every query word must match</option><option value="any">Any query word can match</option></select></label>
          <label className="check"><input type="checkbox" checked={options.synonyms} onChange={(event) => setOptions({ ...options, synonyms: event.target.checked })} /> Expand local synonyms</label>
        </div>
      </>}
      <div className="button-group">
        <button type="button" disabled={!modified} onClick={() => { setKind("fielded"); setOptions(defaultOptions); }}><RotateCcw size={15} aria-hidden="true" /> Restore candidate v1</button>
      </div>
      <p className="micro" role="status">{modified
        ? "Exploratory settings. Changes chosen after viewing these results are not holdout evidence."
        : "Candidate v1 settings were fixed before the first scoring run and have not been tuned on this set."}</p>
    </section>

    <section className="panel settings" aria-labelledby="scorecard-title">
      <h2 id="scorecard-title">Scorecard</h2>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Scorecard metrics table"><table className="fit-table">
        <caption>{scorecard.current.answerable_queries} answerable queries have a clip graded {relevantGrade} or higher. {scorecard.current.unmatched_queries} unmatched queries are scored only on what they return.</caption>
        <thead><tr><th scope="col">Metric</th><th scope="col">Current</th><th scope="col">Candidate</th><th scope="col">Change</th></tr></thead>
        <tbody>{metricRows.map((row) => {
          const before = scorecard.current[row.key] as number | null;
          const after = scorecard.candidate[row.key] as number | null;
          const format = (value: number | null) => row.ratio ? score(value) : row.of ? `${value} of ${scorecard.current[row.of]}` : String(value);
          return <tr key={row.key}><th scope="row">{row.label}</th><td>{format(before)}</td><td>{format(after)}</td><td>{difference(row, before, after)}</td></tr>;
        })}</tbody>
      </table></div>
      <p role="status">Per query: {scorecard.changes.improved} improved, {scorecard.changes.regressed} regressed, {scorecard.changes.unchanged} unchanged. {scorecard.changes.order_changed} queries changed their top {cutoff} order.</p>
      <details className="genre-details"><summary>Results by query intent</summary><div className="table-wrap" tabIndex={0} role="region" aria-label="Results by query intent table"><table className="fit-table">
        <caption>Answerable intents report nDCG@{cutoff} and MRR@{cutoff}. Unmatched queries report how many were left empty.</caption>
        <thead><tr><th scope="col">Intent</th><th scope="col">Queries</th><th scope="col">Current</th><th scope="col">Candidate</th></tr></thead>
        <tbody>{intents.map((intent) => {
          const { queries, current, candidate: next } = scorecard.by_intent[intent];
          const cell = (summary: typeof current) => intent === "unmatched" ? `${summary.unmatched_correctly_empty} of ${queries} empty`
            : `nDCG ${score(summary.ndcg)}, MRR ${score(summary.mrr)}`;
          return <tr key={intent}><th scope="row">{intentLabels[intent]}</th><td>{queries}</td><td>{cell(current)}</td><td>{cell(next)}</td></tr>;
        })}</tbody>
      </table></div></details>
    </section>

    <section className="panel settings" aria-labelledby="queries-title">
      <div className="lab-panel-head"><h2 id="queries-title">Query diagnostics</h2>
        <label>Show <select value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
          <option value="all">All queries ({scorecard.rows.length})</option>
          <option value="regressed">Regressed ({scorecard.changes.regressed})</option>
          <option value="improved">Improved ({scorecard.changes.improved})</option>
          <option value="order">Order changed ({scorecard.changes.order_changed})</option>
          {intents.map((intent) => <option key={intent} value={intent}>{intentLabels[intent]} ({scorecard.by_intent[intent].queries})</option>)}
        </select></label></div>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Query diagnostics table"><table className="fit-table">
        <caption>Select a query to compare its ranked results and labels.</caption>
        <thead><tr><th scope="col">Query</th><th scope="col" className="intent-col">Intent</th><th scope="col">Current nDCG</th><th scope="col">Candidate nDCG</th><th scope="col">Change</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.current.id} className={row.current.id === detail.current.id ? "selected-row" : undefined}>
          <th scope="row"><button type="button" className="query-button" aria-pressed={row.current.id === detail.current.id}
            onClick={() => setSelected(row.current.id)}>{row.current.query}</button></th>
          <td className="intent-col">{intentLabels[row.current.intent]}</td>
          <td>{row.current.answerable ? score(row.current.ndcg) : `${row.current.returned.length} returned`}</td>
          <td>{row.candidate.answerable ? score(row.candidate.ndcg) : `${row.candidate.returned.length} returned`}</td>
          <td className={`change-${row.change}`}>{changeLabels[row.change]}{row.order_changed && row.change === "unchanged" ? ", reordered" : ""}</td>
        </tr>)}</tbody>
      </table></div>
      {!rows.length && <p className="micro">No queries match this filter.</p>}
    </section>

    <QueryDetail row={detail} />

    <section className="panel settings"><h2>Method and limits</h2><dl className="definitions">
      <dt>Labels</dt><dd>Grades run from 0 (judged not relevant) to 3 (primary target). A clip graded {relevantGrade} or higher counts as relevant for MRR and the top-{hitCutoff} hit rate. Graded nDCG uses gain 2^grade minus 1 and the ideal order of each query’s labels.</dd>
      <dt>Unjudged clips</dt><dd>Clips without a label earn no gain and are counted separately, so a ranker cannot look better by returning clips nobody reviewed.</dd>
      <dt>Unmatched queries</dt><dd>They have no relevant clip, so they stay out of MRR and nDCG. Any clip returned for them counts as a false positive.</dd>
      <dt>Reproducibility</dt><dd>Both rankers break score ties by clip ID. Label fingerprint <code className="wordwrap">{relevanceSet.queries_sha256}</code>.</dd>
      <dt>Scope</dt><dd>This is an offline check on fictional clips. It does not measure click-through, plays, or watch time, and it is separate from the MovieLens recommendation metrics.</dd>
    </dl>
      <button type="button" className="primary" onClick={exportScorecard}><Download size={16} /> Export search scorecard JSON</button></section>
  </div>;
}
