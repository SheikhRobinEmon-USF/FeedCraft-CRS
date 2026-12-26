# FeedCraft

FeedCraft is a recommendation lab for short clips. Pick a fictional profile, swipe or use arrow keys in the screening room, and react to clips. Refresh to watch the playlist reorder, or freeze the candidate pool and change the exploration slider to compare ranks. The searchable Catalog exposes all clips. The Control Room compares three MovieLens baselines, replays a fictional session against two ranking policies, shows controlled top-10 checks for the demo catalog, and scores catalog search against frozen relevance labels.

## Demo access

- [Private hosted demo](https://feedcraft-recommendation-lab.kinddisc17.chatgpt.site/) requires the site owner’s ChatGPT sign-in.
- Public GitHub Pages publishing is pending repository Pages configuration. The current [release status](PROJECT_STATUS.md#november-30-2026-release-check) records the blocker and the verified local build.

## Run the browser demo locally

With Node.js 24, npm, Python 3, and Make installed, run:

```sh
make demo
```

Open [localhost:3000](http://127.0.0.1:3000). Installation downloads locked npm dependencies. After the build, the app needs only its static files. The repository includes the recorded aggregate evaluation, 102 silent simulated clips across 10 genres, all with caption tracks, and a browser-local ranker. Preferences and feedback live in the current tab session.

In **For You → Feed tuning**, turn on **Limit to 2 clips per creator** to cap each recommendation queue. The cap is off by default and a constrained pool can return a shorter queue. In **Policy Simulator → Creator Exposure Guardrail**, compare the seeded top-10 queues and export the metrics, rankings, and inputs as experiment JSON. The creators and relevance grades are synthetic. [Creator exposure methodology](EVALUATION.md#seeded-creator-exposure-check)

In **Catalog**, an empty search can suggest a spelling correction, search the same query across all genres, or find related clips using local synonyms. The catalog keeps your search and genre until you choose a recovery action. The demo sends no search queries to an external service. [Recovery evaluation](EVALUATION.md#catalog-zero-result-recovery)

**Undo last feedback** reverses your most recent like, dislike, save, removal from saved clips, or skip. If that choice already shaped the queue, the queue is re-ranked without it; if it was still pending, it is dropped before the next refresh. The control sits in Session signals and Preferences, and each feedback notification offers Undo. With the optional local API, events the API has already accepted stay in place because the API has no delete route. [Undo checks](EVALUATION.md#recommendation-feedback-undo)

In **Search Relevance**, the Control Room scores the live catalog search and a configurable candidate ranker on the same 30 pinned queries with frozen labels. It reports MRR@10, graded nDCG@10, top-5 hit rate, empty answers, and false positives on unmatched queries. Select any query to compare both ranked lists, their labels, and rank movement, or export the scorecard as JSON. [Search relevance evaluation](EVALUATION.md#catalog-search-relevance-scorecard)

## Run the optional API and research pipeline

Install Python 3.12 and [uv](https://docs.astral.sh/uv/), then run:

```sh
make setup
make data-small train evaluate demo-export
make test
```

Use separate terminals for `make api` and `make web`. Toggle **Use local API with synthetic ALS on refresh** in Preferences. The API docs are at [localhost:8000/docs](http://127.0.0.1:8000/docs). `docker compose up --build` can substitute for `make api` and publishes the API port only on loopback.

For browser tests, install Chromium with `cd apps/web && npx playwright install chromium` and run `make screenshots` from the root. For a disposable local HTTP load test, run `make benchmark`.

## Research records

- [UI/UX research](docs/UX_RESEARCH.md) summarizes industry patterns, the current UX audit, and redesign priorities.
- [Evaluation protocol](EVALUATION.md) defines the metrics, candidates, and cutoffs.
- [Architecture](ARCHITECTURE.md) describes the ranking stages, API boundaries, and data flow.
- [Data and media sources](DATA_LICENSES.md) documents what the repository distributes.
- [Build status](PROJECT_STATUS.md) records verification and release constraints.
- [FeedCraft specification](docs/BUILD_SPEC.md) preserves the project brief.

## Publish the static demo

Set the repository’s Pages source to **GitHub Actions**. Then run **Deploy browser demo** from the Actions tab. Once Pages is enabled, pushes to `main` also run the workflow, which builds the static export at the configured project path. The optional local API and the raw MovieLens dataset stay local.
