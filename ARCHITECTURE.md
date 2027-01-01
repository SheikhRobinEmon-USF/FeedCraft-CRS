# Architecture

```mermaid
flowchart LR
    A[MovieLens archive] --> B[Checksum and temporal split]
    B --> C[Popularity, ItemKNN, implicit ALS]
    C --> D[Validation and test metrics]
    D --> E[evaluation.json]
    E --> F[Models and Evaluation pages]
    G[Catalog and session events] --> H[Browser ranker]
    G --> I[FastAPI service]
    I --> J[SQLite sessions and traces]
    I --> K[Rules and synthetic ALS]
    H --> L[Feed and Rank Inspector]
    K --> L
```

There are two independent paths. The offline pipeline evaluates baselines on MovieLens and writes aggregate results to JSON. The demo ranks the fictional clip catalog, either in the browser or through the optional API. MovieLens models are never used to rank demo clips.

## Browser ranking

`apps/web/src/rank.ts` is a pure function of the session events, the policy, and the catalog.

1. **Candidates.** All clips, or a frozen list of IDs when the candidate pool is frozen. Clips that the inventory feed (`fixtures/inventory.json`) marks unavailable, or does not list, are removed first. Then hidden genres, the intensity limit, and optionally seen clips are removed. Each removal is recorded with its reason.
2. **Scoring.** Each clip gets an additive score: popularity, selected interests, genre affinity from the latest like or dislike and the current saved state per clip, an exploration bonus for less popular clips, and a penalty for repeat exposure.
3. **Post-ranking.** A greedy pass adds a penalty for genres already placed higher in the list. If the creator cap is on, it skips clips from creators who already have two slots.

The Rank Inspector shows the same contributions the ranker summed, so the displayed score always equals the score used. Scores are ranking values and are not calibrated probabilities.

Feedback is pending until the next refresh. The state keeps the event log, the snapshot of events used for the visible ranking, and the ranking itself. Undo removes the last deliberate choice from the log and, if it was in the snapshot, re-ranks without it.

Catalog search also runs in the browser. The live search is an exact phrase filter. The Search Relevance page compares it with a fielded ranker in `catalog-search.ts` against labels in `fixtures/search_relevance.json`.

## API

`services/api/app.py` serves recommendations for the same catalog. Its ALS model is fitted on seeded synthetic interactions. A session's positive feedback is folded into the fixed item factors, and the collaborative score is the clipped dot product. With too little positive feedback, the API falls back to the rules ranker.

- Each session gets a random 256-bit token. The server stores only its hash, and every query is scoped to it.
- Event IDs make uploads idempotent. Reusing an ID with a different payload returns a conflict. The browser tracks how many events the API has accepted and resumes from there.
- Request size, history length, result count, request rate, and stored traces are bounded. Expired sessions are deleted when a new one opens.
- The API applies the same inventory gate as the browser, and `/api/catalog` returns each clip's availability record with the feed version.
- The service binds to loopback and allows only the local web origins through CORS. There is no delete route for events, so undo cannot reverse events the API already accepted.

Request and response schemas are in `packages/contracts`. Responses include candidate IDs, removal reasons, the final order, the model version, and per-clip score contributions.

## Offline pipeline

`scripts/pipeline.py` runs `download`, `prepare`, `train`, `evaluate`, and `export`. The download is verified against a pinned SHA-256 digest. Fitted arrays are written and read by the pipeline only, and NumPy loads them with pickle disabled. See [EVALUATION.md](EVALUATION.md) for the protocol.
