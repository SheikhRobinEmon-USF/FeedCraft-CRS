# Evaluation

This document covers four evaluations: the MovieLens baselines, the creator exposure check, the catalog search checks, and the feedback undo tests. Only the MovieLens results come from real user data. The others use the fictional catalog and test how the system responds to known inputs.

## MovieLens 100K baselines

Reproduce with `make data-small train evaluate demo-export` (Python 3.12, pinned dependencies). The results are written to `artifacts/evaluation.json` and copied to [`apps/web/public/demo/evaluation.json`](apps/web/public/demo/evaluation.json).

### Protocol

- **Split.** Global time cutoffs at the 70th and 85th percentiles of rating timestamps, with ties assigned to the later split. This gives 69,997 train, 15,003 validation, and 15,000 test ratings.
- **Training.** Validation models are fitted on train. Test models are refitted on train plus validation with the same settings. The model is selected on validation nDCG@10.
- **Candidates.** Every movie observed before the cutoff, minus the viewer's earlier ratings. Each viewer gets one list of 10.
- **Relevance.** Held-out ratings of 4 or 5 are positives. Unrated movies are treated as unjudged.
- **Eligible viewers.** Viewers with prior history and at least one available, unseen positive in the evaluation window. Cold viewers and positives on unavailable movies are counted separately.
- **Models.** Popularity counts ratings of 4 or more. ItemKNN keeps 60 cosine neighbours per item. Implicit ALS uses 24 factors, 12 iterations, confidence 1 + 20 on positives, regularization 0.2, and seed 42. Score ties break on popularity, then item ID.

### Metrics

- **nDCG@10** uses binary gains, normalized by the ideal ordering of up to 10 positives. **Recall@10** is hits over eligible positives. **MRR@10** is the reciprocal rank of the first hit. **Hit rate** is the share of viewers with at least one hit.
- **Coverage** is unique recommended items over the catalog at the cutoff. **Genre diversity** is the mean pairwise Jaccard distance between genre vectors. **Novelty** is mean self-information of item popularity, in bits. **Head exposure** is the share of recommendations from the top popularity quintile.
- **Slices.** Genre recall is micro-averaged over positive pairs. Head and long-tail recall use the same popularity quintiles.
- **Uncertainty.** 95% percentile intervals for nDCG from 1,000 bootstrap resamples of viewers.

### Results

| Test split | Popularity | ItemKNN | Implicit ALS |
| --- | ---: | ---: | ---: |
| nDCG@10 | 0.155 | 0.159 | 0.184 |
| nDCG 95% interval | 0.110 to 0.207 | 0.106 to 0.220 | 0.133 to 0.240 |
| Recall@10 | 0.113 | 0.072 | 0.156 |
| MRR@10 | 0.236 | 0.277 | 0.263 |
| Catalog coverage | 0.047 | 0.085 | 0.219 |
| Head exposure | 1.000 | 0.991 | 0.820 |

Popularity led on validation (nDCG@10 0.124, 104 viewers) and is the selected model. ALS scores higher on test (76 viewers), but the intervals overlap heavily.

### Limitations

The filters and the single global cutoff leave a small evaluation cohort. The intervals reflect this split only and do not measure stability across other cutoffs. Explicit ratings from the 1990s say nothing about watch time or engagement with short video.

## Creator exposure check

The Policy Simulator ranks the 102 clips twice from the same four seeded events with the default weights. The second run caps each creator at 2 clips. The fixture gives the most popular clips (popularity 0.73 and above) to one fictional studio to create a concentration problem, and spreads the rest across seven studios.

Concentration is the Herfindahl-Hirschman index (HHI), the sum of squared creator shares across the 10 slots. For the relevance proxy, a clip earns one point per genre it shares with the liked or finished seed clips, and nDCG@10 is computed against the ideal order from the same catalog.

| Metric | Cap off | Cap on |
| --- | ---: | ---: |
| Creator concentration (HHI) | 0.320 | 0.200 |
| Largest creator share | 50% | 20% |
| Clips shown | 10 | 10 |
| Genre relevance proxy (nDCG@10) | 0.927 | 0.927 |

On this fixture the cap lowers concentration without changing the proxy relevance. **Export experiment JSON** on the page includes both rankings, the exposure counts, and the inputs.

## Catalog search

### Zero-result recovery

20 seeded queries return nothing with their starting genre filter. They cover filter conflicts, vocabulary mismatches, and one-edit typos. A query counts as recovered when one of the offered actions (spelling suggestion, search all genres, related clips) returns the expected clip. All 20 recover, against a target of 16. Three more queries with no matching clip check that recovery offers nothing for them. Related search requires every query word to match, either directly or through a local synonym, and ranks title matches above genre and description matches. See [`catalog-search.test.ts`](apps/web/src/catalog-search.test.ts).

### Relevance scorecard

[`fixtures/search_relevance.json`](fixtures/search_relevance.json) holds 30 queries: 8 exact titles, 9 topics, 7 ambiguous words, and 6 queries with no relevant clip. Labels were written from clip metadata before either ranker was scored. Grades run from 0 (a known lexical trap, judged not relevant) to 3 (the intended target). A unit test checks the labels against a SHA-256 fingerprint, so any change requires a new set version.

- **Exact phrase** is the live search: a substring match on title, genres, and description, in catalog order.
- **Fielded candidate** scores each query word by the best field it matches (title 3, genre 2, description 1), requires all words to match, expands synonyms, and adds 2 when the whole query appears in the title. These weights were fixed before the first run. If they are changed on the page, the results are marked exploratory.

A grade of 2 or more counts as relevant. MRR@10 and top-5 hit rate use the first relevant clip. nDCG@10 uses gain 2^grade - 1. These are computed over the 24 answerable queries. The 6 unanswerable queries are scored only on whether they return anything. Unlabelled clips earn no gain and are counted separately.

| Metric | Exact phrase | Fielded candidate |
| --- | ---: | ---: |
| MRR@10 | 0.743 | 0.833 |
| nDCG@10 | 0.741 | 0.772 |
| Top-5 hit rate | 19 of 24 | 20 of 24 |
| Answerable queries with no results | 5 of 24 | 4 of 24 |
| Unanswerable queries left empty | 6 of 6 | 6 of 6 |
| Judged non-relevant clips in top 10 | 4 | 0 |

4 queries improved, 2 regressed, and 24 were unchanged. The candidate avoids substring traps such as "ice" matching "rice", and finds "pottery" through a synonym. It regresses on "bicycle", where a tie on description matches puts a grade 2 clip above the grade 3 clip, and on "lap", which no longer matches "Laps" as a whole word. Neither ranker handles "bread", "printmaking", "running", or "weaving", which would need stemming or a larger vocabulary.

With 30 queries on a fictional catalog, these numbers are a regression check, not evidence of search quality for real users.

## Feedback undo

Undo removes the last like, dislike, save, unsave, or skip. Play and finish events are not undoable. If the event was in the snapshot behind the visible queue, it is removed from the snapshot too and the queue is re-ranked with the same ranker. If it was still pending, only the log changes.

[`feedback-undo.test.ts`](apps/web/src/feedback-undo.test.ts) runs 20 fixtures. They cover each event type on a cold start and after the seeded session, likes replacing dislikes and the reverse, each persona, excluded seen clips, a frozen pool, the creator cap, a hidden genre, the lowest intensity, and zero exploration and diversity. In each fixture the feedback changes the ranking, and undo after a refresh restores the previous ranking exactly: order, scores, traces, candidates, and removals. Undo of pending feedback leaves the snapshot unchanged. Further tests cover repeated undo and events already accepted by the API. Playwright tests cover undo in the browser, after a reload, and while an API refresh is in flight.

These tests check correctness only. How often real viewers correct feedback, and how quickly, has not been measured.
