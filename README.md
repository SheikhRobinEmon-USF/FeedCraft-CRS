# FeedCraft

FeedCraft is a short-video recommendation lab. You react to clips in a feed, refresh, and see how the queue re-ranks and why. A separate set of evaluation pages compares recommendation baselines on MovieLens 100K and tests ranking policies on the demo catalog.

![FeedCraft discovery feed](docs/feed.jpg)

The 102 clips, their creators, and the viewer profiles are fictional. See [Data and media sources](DATA_LICENSES.md).

## Features

- **Feed and queue.** Like, dislike, skip, or save clips, then refresh to re-rank. The browser ranker scores each clip from selected interests, genre affinity from feedback, popularity, and an exploration bonus, and applies a greedy genre diversity penalty.
- **Rank Inspector.** Shows the additive score breakdown for any clip in the queue, including the candidate pool and filter removals.
- **Availability gate.** Clips marked unavailable in a separate inventory feed (expired license, region restriction, or withdrawn) are removed before ranking, in both the browser and the API. The Policy Simulator measures unavailable-clip exposure and fill rate across 30 frozen candidate pools.
- **Feed controls.** Exploration slider, a frozen candidate pool for before/after comparisons, a 2-clips-per-creator cap, hidden genres, and an intensity limit.
- **Undo.** Reverses the last like, dislike, save, unsave, or skip. If the choice had already shaped the queue, the queue is re-ranked without it.
- **Catalog search.** Genre filters, spelling suggestions, and synonym-based related search when a query returns nothing.
- **Models.** Popularity, item-item KNN, and implicit ALS on MovieLens 100K with a chronological split.
- **Policy Simulator.** Replays a fixed session under two ranking policies and measures creator concentration with and without the creator cap.
- **Search Relevance.** Scores the live catalog search and a fielded candidate ranker on 30 labelled queries.
- **Optional API.** A FastAPI service with SQLite session storage and an ALS model fitted on synthetic interactions.

## Results

MovieLens 100K, held-out test split, cutoff 10, 76 eligible viewers:

| Model | nDCG@10 | Recall@10 | Catalog coverage |
| --- | ---: | ---: | ---: |
| Popularity | 0.155 | 0.113 | 0.047 |
| ItemKNN | 0.159 | 0.072 | 0.085 |
| Implicit ALS | 0.184 | 0.156 | 0.219 |

Popularity had the best validation nDCG@10 (0.124), so it is the selected model. The test numbers are reported but were not used for selection. The 95% bootstrap intervals overlap, so the test differences are not conclusive.

Catalog search on the 24 answerable labelled queries:

| Ranker | MRR@10 | nDCG@10 | Top-5 hit rate |
| --- | ---: | ---: | ---: |
| Exact phrase (live) | 0.743 | 0.741 | 19 of 24 |
| Fielded candidate | 0.833 | 0.772 | 20 of 24 |

[EVALUATION.md](EVALUATION.md) covers the method, the metrics, and their limits.

## Running locally

### Browser demo

Requires Node.js 24 and Python 3 (used only to serve the static files).

```sh
make demo
```

Then open http://127.0.0.1:3000. The app is a static export, and the ranking runs in the browser. Session state lives in the tab and is cleared when the tab closes.

### Pipeline, API, and tests

Requires Python 3.12 and [uv](https://docs.astral.sh/uv/).

```sh
make setup
make data-small train evaluate demo-export
make test
```

`make data-small` downloads MovieLens 100K and checks its SHA-256 digest. The raw data and fitted models stay in ignored local directories.

To use the API, run `make api` and `make web` in separate terminals, then turn on **Use local API with synthetic ALS on refresh** under Preferences. The OpenAPI docs are served at http://127.0.0.1:8000/docs. `docker compose up --build` is an alternative to `make api`.

Browser tests use Playwright. Install Chromium once with `cd apps/web && npx playwright install chromium`, then run `make screenshots`. Running `make benchmark` gives a local HTTP latency check.

## Project layout

```
apps/web/            Next.js app (static export), browser ranker, Vitest and Playwright tests
services/recs/       Data download and split, baselines, metrics, synthetic demo model
services/api/        FastAPI service
scripts/             Pipeline and benchmark entry points
fixtures/            Catalog, personas, seed events, search relevance labels
packages/contracts/  JSON schemas for interactions and recommendation responses
tests/               Pytest suite
```

[ARCHITECTURE.md](ARCHITECTURE.md) describes the ranking stages and the API.

## Deployment

The `Deploy browser demo` workflow publishes the static export to GitHub Pages. It runs on pushes to `main` once Pages is enabled with **GitHub Actions** as its source.

## Limitations

- The inventory feed is a static fixture. Availability is checked when the queue is ranked, not again when a clip is shown.
- The demo catalog is small and synthetic. Results on it show how the ranker responds to a given input, not how real viewers would behave.
- MovieLens 100K is an old explicit-rating dataset. Offline nDCG says nothing about watch time or retention.
- The API is designed for a single local user. A hosted multi-user version would need authentication, managed storage, and distributed rate limiting.

## License

Code is MIT licensed. MovieLens data is subject to the GroupLens terms. See [DATA_LICENSES.md](DATA_LICENSES.md).
