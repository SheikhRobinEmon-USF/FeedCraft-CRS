# Project status

The source archive included specifications for three projects. The original FeedCraft brief is in [docs/BUILD_SPEC.md](docs/BUILD_SPEC.md). The starter prompt embedded in that brief describes the first delivery slice. The implementation covers the FeedCraft P0 milestones and the exploration, replay, and reporting work that those milestones depend on.

| Milestone | Implementation and acceptance checks |
| --- | --- |
| M0 | Locked dependencies, setup commands, original simulated media and licensing, CI definition, exported demo. |
| M1 | Checksum-validated MovieLens 100K ingestion, three time/availability leakage checks, catalog and event contract. |
| M2 | Popularity and itemKNN measured on the same full available catalog; the report shows cohort sizes and cutoffs. |
| M3 | Weighted implicit ALS fitted on real ratings for offline evaluation. A separate seeded synthetic ALS model supports the optional demo API. Candidate filters, cold-start rules, and additive score traces are exercised by unit and API tests. |
| M4 | 102 playable simulated clips across 10 genres, a searchable catalog, three personas, saved clips and session history, feedback-aware refresh, content filters, and keyboard-accessible navigation. |
| M5 | Rank inspector, historical comparison, genre and activity slices, frozen-pool fictional replay, and downloadable experiment JSON. |
| M6 | Browser export, Pages and CI workflow definitions, local Docker API setup, accessibility and browser tests, and a disposable concurrent-request benchmark. The static release was smoke-tested at the GitHub Pages base path. The connected GitHub integration returned HTTP 403 when asked to enable Pages. |

## November 30, 2026 release check

- GitHub reported Pages disabled for `main` at `b5f4130`. The Pages home, `/feed/`, `/test/`, and `/lab/simulator/` all returned HTTP 404. The GitHub integration returned HTTP 403 when creating the Pages site, and the shared browser was signed out of GitHub. The repository administrator needs to set **Settings → Pages → Source → GitHub Actions**. [Pages settings](https://github.com/SheikhRobinEmon-USF/FeedCraft-CRS/settings/pages)
- The [main verification run](https://github.com/SheikhRobinEmon-USF/FeedCraft-CRS/actions/runs/46026215758) passed. The [most recent Pages workflow](https://github.com/SheikhRobinEmon-USF/FeedCraft-CRS/actions/runs/46026215663) skipped deployment while Pages was disabled. The prior failure occurred at `actions/configure-pages` before the build. Manual dispatch is pending Pages activation. [Prior failed run](https://github.com/SheikhRobinEmon-USF/FeedCraft-CRS/actions/runs/46023722082)
- `make setup` and `make test` passed with Node.js 24 and Python 3.12. The root-path static export passed 12 desktop and mobile Playwright tests using installed Chromium. Four optional local-API cases were skipped for the static-only run.
- A fresh Chromium context checked the production-base-path export served locally at `/FeedCraft-CRS`. Direct loads and reloads passed for home, feed, and simulator. The test route loaded directly, reset the session, and redirected to the feed, which reloaded successfully. Playback and WebVTT, feedback reranking, rank explanation, parsed experiment JSON, and keyboard navigation at a mobile viewport passed. The smoke observed no failed script, clip, or caption responses or uncaught page errors. [Local demo instructions](README.md#run-the-browser-demo-locally)

## Recorded verification

- `make data-small train evaluate demo-export` ran the complete pipeline. The archive checksum matched and the split contained 69,997 train, 15,003 validation, and 15,000 test ratings.
- Popularity led validation nDCG@10 at 0.1239 (104 eligible viewers). In the held-out test, nDCG@10 was 0.1554 for popularity, 0.1595 for itemKNN, and 0.1837 for ALS (76 eligible viewers). Selection remained based on validation.
- Ruff, TypeScript, and ESLint passed. Pytest passed 11 tests, Vitest passed 5 tests, and Playwright covers desktop and mobile playback, API-backed reranking, catalog filtering, and automated axe checks on the discovery route.
- On December 18, 2026, the catalog search relevance scorecard was added. Vitest passed 21 tests and Playwright passed 18 desktop and mobile tests (4 API-dependent tests skipped), including automated axe checks on the Search Relevance route. The Python suite was not rerun because no Python code changed.
- On December 26, 2026, recommendation feedback undo was added. Vitest passed 65 tests, including 20 refreshed and 20 pending undo fixtures, and Playwright passed 20 desktop and mobile tests (4 API-dependent tests skipped). Playwright with the local API passed all 26 tests, including a test that blocks undo during an in-flight API refresh.
- On December 26, 2026, the GitHub Actions verification job began failing at the MovieLens download on runner image ubuntu26/20261214. files.grouplens.org now chains to the emSign Root TLS CA - G1, which the updated Ubuntu CA store omits. The download now verifies against the pinned certifi bundle, with certificate and hostname checks still required and the archive SHA-256 check unchanged. Pytest passed 16 tests and the full workflow passed.
- The catalog checks compare fixed candidate pools and report changes in the top 10. In the 102-clip catalog, Architecture preference moved Architecture clips from 1 to 9 and Travel preference moved Travel clips from 2 to 9. Technology feedback moved Technology clips from 2 to 6 with both liked clips excluded. The simulated catalog measures policy response. MovieLens measures ranking on historical ratings.
- `make benchmark` measures startup to health, the first ALS request, and warm HTTP p50/p95 with 120 requests in batches of 24. The expanded catalog returns all 20 requested results. An earlier run with the six-clip catalog on the Linux x86-64 cloud runner with Python 3.12.14 completed 120/120 warm requests with p50 73.58 ms and p95 114.63 ms. Startup to health was 501.91 ms and the first ALS request took 142.83 ms. Concurrent cloud work produced higher latencies in other runs. Those timings describe the original six-clip fixture.
- `npm audit` and `pip-audit` reported no known vulnerabilities in the pinned dependency sets at build time.

SQLite is scoped to the loopback demo. The simulator uses fictional popularity and genre overlap. A hosted multi-user API, real streaming platform integrations, neural rankers, and real traffic experiments are deferred.
