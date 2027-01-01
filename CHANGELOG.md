# Changelog

## 2027-01-04

- Added an inventory availability gate. A separate feed marks 12 clips unavailable, and both rankers remove them before scoring. Clips without a record are blocked. The catalog labels unavailable clips and their watch pages cannot be played.
- The Policy Simulator compares 30 frozen candidate pools with the gate off and on. With the gate on, no unavailable clip is queued.
- The creator exposure check now runs on the 90 available clips, so its recorded numbers changed (concentration with the cap off is 0.340, and the cap now costs 0.064 of proxy relevance).

## 2026-12-26

- Added undo for the last like, dislike, save, unsave, or skip. Applied feedback is removed and the queue is re-ranked. Undo is disabled while a refresh is in flight.
- The MovieLens download now verifies TLS against the pinned certifi bundle. Ubuntu 26.04 runner images dropped the root that files.grouplens.org chains to.

## 2026-12-18

- Added the Search Relevance page: 30 labelled queries, MRR@10, graded nDCG@10, and top-5 hit rate for the live search and a fielded candidate ranker.

## 2026-12-11

- Empty catalog searches now offer a spelling suggestion, a search across all genres, and synonym-based related clips.

## 2026-12-06

- Added an optional 2-clips-per-creator cap and a creator concentration comparison in the Policy Simulator.

## 2026-11-27

- Expanded the catalog to 102 clips across 10 genres with caption tracks.
- Fixed feedback handling, API retries, and queue navigation.

## 2026-11-26

- First release: browser ranker, Rank Inspector, MovieLens baselines (popularity, ItemKNN, implicit ALS), Policy Simulator, and the optional FastAPI service.
