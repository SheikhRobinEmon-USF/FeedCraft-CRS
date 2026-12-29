# MovieLens 100K evaluation

Run `make data-small train evaluate demo-export` using Python 3.12 and the pinned dependencies. The pipeline validates the archive digest, sorts events by timestamp, fits fixed-seed models, and produces `artifacts/evaluation.json`. The export copies the aggregate JSON to the web app.

## Temporal protocol

Global cutoffs are computed at the 70th and 85th percentiles of observed timestamps. All boundary ties stay on the later side. The run contains 69,997 train, 15,003 validation, and 15,000 test ratings. Validation ranks from train history. The fixed models are refitted on train plus validation for test. Selection is made by validation nDCG@10. ALS uses 24 factors, 12 iterations, confidence 1 + 20 for positive observations, regularization 0.2, and seed 42. ItemKNN retains 60 neighbors per item.

Each viewer gets one recommendation list at the cutoff. Candidates include every item observed before that cutoff except the viewer’s prior ratings. Ratings of four or five count as positives. Missing ratings are unjudged. The eligible population has prior history and an available, unseen positive in the evaluation window. Positive pairs for unavailable items and viewers with no history are counted separately. Item availability is inferred from the first historical observation, so an already available movie without a rating can be excluded. Popularity breaks model score ties before ascending item ID.

## Metrics

- **Recall@10** is retrieved positives divided by eligible positives. **nDCG@10** divides discounted binary gains by the ideal discounted gain for up to ten positives. **MRR@10** is reciprocal rank of the first hit, or zero. **Hit rate** is the share of viewers with at least one hit.
- **Catalog coverage** uses unique recommended items divided by the cutoff catalog. **Genre diversity** is mean pairwise Jaccard distance of MovieLens genre vectors. **Novelty** is mean smoothed self-information of recommended item popularity in bits. **Head share** is the recommendation share in the top popularity quintile.
- **Genre recall** is micro-averaged over eligible positive viewer–movie pairs tagged with each genre. Multi-genre pairs appear in each applicable slice.
- **Activity slices** use fewer than 20 prior ratings for sparse viewers. Head and long-tail recall use the same history-derived popularity quintile. The rater bootstrap reports a 95% percentile interval for mean nDCG, using 1,000 resamples.
- These metrics reflect an older explicit-rating sample. Filtering and the global cutoff substantially reduce evaluation cohort size. The uncertainty intervals are conditional on the chosen split and weighting. They omit model stability over alternative cutoffs and give no estimate of clip watch time or real engagement.

See the committed [evaluation JSON](apps/web/public/demo/evaluation.json) for both splits, sample sizes, and all model results.

## Seeded creator exposure check

The Policy Simulator ranks the same 102 fictional clips twice with the default ranking weights and the same four seeded events. The guardrail caps the second queue at two clips per creator. The fixture assigns the highest-popularity clips (0.73 and above) to one fictional studio to model a concentration scenario. Other clips are distributed across seven fictional studios. The cap operates across one returned queue.

Each returned slot contributes one exposure. Creator concentration uses the Herfindahl–Hirschman index (HHI), the sum of squared creator shares on a 0–1 scale. For simulated nDCG@10, a clip earns one relevance point per genre it shares with liked or finished seed clips. The ideal ranking comes from the same eligible catalog for both queues. This relevance proxy measures genre alignment in the fixture.

| Metric | Guardrail off | Guardrail on |
| --- | ---: | ---: |
| Creator concentration (HHI) | 0.320 | 0.200 |
| Largest creator share | 50% | 20% |
| Clips shown | 10 | 10 |
| Simulated relevance (nDCG@10) | 0.927 | 0.927 |

The seeded comparison had a 0.000 change in simulated nDCG@10. **Export experiment JSON** in the Policy Simulator includes both rank orders, creator exposure counts, relevance grades, and policy inputs.

## Catalog zero-result recovery

The seeded check covers 20 queries that produce zero exact results with their starting genre. It counts a recovery when an offered search action returns the expected clip from the catalog metadata. Browsing the catalog without the query does not count. The cases cover filter conflicts, vocabulary differences, and one-edit typos. Three additional unmatched queries verify that the catalog offers no unsupported search matches.

The current build recovers **20 of 20** seeded queries against a target of **16 of 20**. Related search requires a match for every distinct query token using the original word or a local synonym. It favors title matches over genre and description matches, with clip ID breaking score ties. The seeded result measures fixture coverage. It does not measure how often viewers choose a recovery action or play a clip in a live session. [Seed queries and expected clips](apps/web/src/catalog-search.test.ts)

## Catalog search relevance scorecard

The Search Relevance view in the Control Room runs the live catalog search and a candidate ranker on the same 30 pinned queries in [`fixtures/search_relevance.json`](fixtures/search_relevance.json): 8 exact titles, 9 topics, 7 ambiguous words, and 6 unmatched queries. The labels were written from clip titles, genres, and descriptions before any ranker was scored against them. Grades run from 0 (a known lexical trap judged not relevant) to 3 (primary target). A unit test checks the label set against a recorded SHA-256 fingerprint, so any label edit requires a new set version.

- **Current** is the live catalog search: an exact phrase filter over title, genres, and description that returns matches in catalog order.
- **Candidate v1** scores each distinct query word by the best field it matches (title 3, genre 2, description 1), requires every word to match, expands the local recovery synonyms, and adds 2 points when the whole query appears in the title. These settings were fixed before the first scoring run. Settings changed in the view after viewing results are labeled exploratory.

A clip graded 2 or higher counts as relevant. **MRR@10** and **top-5 hit rate** use the first relevant clip. **Graded nDCG@10** uses gain 2^grade minus 1 against the ideal order of each query's labels. These three metrics cover the 24 answerable queries. Unmatched queries stay out of them and are scored on whether they return anything. Unlabeled clips earn no gain and are counted separately, as are clips judged not relevant. Both rankers break ties by clip ID.

| Metric | Current | Candidate v1 |
| --- | ---: | ---: |
| MRR@10 | 0.743 | 0.833 |
| Graded nDCG@10 | 0.741 | 0.772 |
| Top-5 hit rate | 0.792 (19 of 24) | 0.833 (20 of 24) |
| Answerable queries with no results | 5 of 24 | 4 of 24 |
| Unmatched queries left empty | 6 of 6 | 6 of 6 |
| Judged non-relevant clips in top 10 | 4 | 0 |
| Unjudged clips in top 10 | 0 | 0 |

At the query level, 4 queries improved, 2 regressed, and 24 were unchanged, and 8 queries changed their top-10 order. The candidate removes substring traps such as "ice" matching "rice" and "ridge" matching "bridge", and it finds "pottery" through a synonym. It regresses on "bicycle", where two description matches tie and the clip ID order places a grade 2 clip above the grade 3 clip, and on "lap", where whole-word matching misses "Lamps & Laps". Both rankers return nothing for "bread", "printmaking", "running", and "weaving", which need stemming or broader vocabulary. These results describe this fixed fictional set and are not holdout evidence for settings tuned on it. They do not measure click-through, plays, watch time, or revenue, and they are separate from the MovieLens recommendation metrics.

Unit tests confirm that identical policies produce identical metrics, that moving the only relevant clip down lowers MRR, that unjudged clips and empty answers are reported separately, that returning clips for an unmatched query counts as a regression, and that all 30 query outputs reproduce. [Scorecard tests](apps/web/src/search-relevance.test.ts)

## Recommendation feedback undo

Undo removes the most recent deliberate choice from the tab's event log: a like, dislike, save, removal from saved clips, or skip. Play and finish events are playback telemetry and are never offered. If the choice was part of the snapshot that ranked the visible queue, it also leaves the snapshot and the queue is recomputed by the same browser ranker. If it was still pending, only the log changes, because it had not affected the queue. Repeated undo walks back through earlier choices. With the optional local API, events the API has already accepted are locked, since the API has no delete route.

The unit suite runs 20 deterministic fixtures. They cover each undoable kind on a cold start and after the seeded session, a like that replaced a dislike and the reverse, the three demo profiles' interests and exploration, excluded seen clips, a frozen candidate pool, the creator cap, a hidden genre, the calm intensity cap, and zero exploration and diversity. In every fixture the feedback changes the ranking, and undoing it after a refresh restores the exact previous ranking: order, scores, score traces, candidate IDs, and removals. The same 20 fixtures confirm that undoing pending feedback leaves the ranked snapshot untouched. Further tests cover playback telemetry, several undos in a row, and events locked by the API. A browser test likes and saves a clip, refreshes, undoes both, and confirms the queue returns to its original order, including after a reload. [Undo tests](apps/web/src/feedback-undo.test.ts)

These checks measure correctness on fictional sessions. Preference correction rate and time to recover from accidental feedback have not been measured with real viewers.
