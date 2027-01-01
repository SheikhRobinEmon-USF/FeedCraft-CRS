import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from services.api import app as server
from services.recs.demo import CATALOG, INVENTORY, SEED_EVENTS, rank


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(server, "DB_PATH", tmp_path / "demo.db")
    server.app.state.rate_window.clear()
    with TestClient(server.app) as client:
        yield client


def session(client):
    response = client.post("/api/demo/session", json={"profile_id": "cold"})
    assert response.status_code == 201
    return {"Authorization": f"Bearer {response.json()['token']}"}


def test_bounded_input_and_model_allowlist(client):
    assert client.post("/api/recommendations", json={}).status_code == 401
    auth = session(client)
    for payload in ({"n": 21}, {"ranking_policy": {"exploration": 1.5}}, {"model_version": "../elsewhere"},
                    {"profile_id": "other"}, {"ranking_policy": {"hidden": ["unknown"]}},
                    *({"ranking_policy": {"creator_cap": cap}} for cap in (0, 21, 1.5, True, "2"))):
        assert client.post("/api/recommendations", headers=auth, json=payload).status_code == 422
    assert client.post("/api/recommendations", headers=auth, content=b"x" * 17_000).status_code == 413


def test_session_isolation_idempotency_and_reset(client):
    auth, stranger = session(client), session(client)
    event = {"item_id": "wild-water", "event_type": "like", "event_id": "sample-000"}
    assert client.post("/api/interactions", headers=auth, json=event).json()["duplicate"] is False
    assert client.post("/api/interactions", headers=auth, json=event).json()["duplicate"] is True
    assert client.post("/api/interactions", headers=auth, json={**event, "event_type": "skip"}).status_code == 409
    ranking = client.post("/api/recommendations", headers=auth, json={"model_version": "als"}).json()
    assert ranking["model_version"] == "synthetic-als-v1"
    assert any(row["trace"]["Collaborative retrieval"] > 0 for row in ranking["items"])
    trace = f"/api/recommendations/{ranking['request_id']}/trace"
    assert client.get(trace, headers=auth).json() == ranking
    assert client.get(trace, headers=stranger).status_code == 404
    assert client.post("/api/recommendations", headers=stranger, json={}).json()["cold_start"]
    assert client.post("/api/demo/reset", headers=auth).json()["reset"]
    assert client.get(trace, headers=auth).status_code == 404
    assert client.post("/api/recommendations", headers=auth, json={"model_version": "als"}).json()["model_version"] == "catalog-rules-v1"


def test_catalog_and_simulator(client):
    page = client.get("/api/catalog?limit=2").json()
    second = client.get(f"/api/catalog?cursor={page['next_cursor']}&limit=2").json()
    assert not ({row["id"] for row in page["items"]} & {row["id"] for row in second["items"]})
    result = client.post("/api/lab/replay", json={"n": 4}, headers=session(client)).json()
    assert result["synthetic"]
    assert result["familiar"]["candidate_ids"] == result["exploratory"]["candidate_ids"]
    assert result["familiar"]["items"] != result["exploratory"]["items"]


def test_catalog_pages_and_frozen_pool_include_every_clip(client):
    expected = [clip["id"] for clip in CATALOG]
    assert len(expected) >= 100
    ids = []
    cursor = 0
    while cursor is not None:
        page = client.get(f"/api/catalog?limit=50&cursor={cursor}").json()
        ids.extend(clip["id"] for clip in page["items"])
        cursor = page["next_cursor"]
    assert ids == expected

    response = client.post("/api/recommendations", headers=session(client),
                           json={"n": 20, "ranking_policy": {"candidate_ids": ids}})
    assert response.status_code == 200
    ranked = response.json()
    available = [clip_id for clip_id in expected if INVENTORY[clip_id]["status"] == "available"]
    assert ranked["candidate_ids"] == available
    assert len({row["item_id"] for row in ranked["items"]}) == 20


def test_unavailable_clips_never_reach_the_queue(client):
    unavailable = {clip_id for clip_id, record in INVENTORY.items() if record["status"] == "unavailable"}
    assert len(unavailable) == 12
    page = client.get("/api/catalog?limit=50").json()
    assert page["inventory_version"] == "inventory-2027-01-04"
    assert {row["id"] for row in page["items"] if row["availability"]["status"] == "unavailable"} <= unavailable

    auth = session(client)
    frozen = sorted(unavailable) + ["blue-hour", "night-shift"]
    ranked = client.post("/api/recommendations", headers=auth,
                         json={"n": 6, "ranking_policy": {"candidate_ids": frozen}}).json()
    assert [row["item_id"] for row in ranked["items"]] == ["blue-hour", "night-shift"]
    gated = {row["item_id"]: row for row in ranked["removals"] if row["reason"] == "unavailable"}
    assert set(gated) == unavailable
    assert gated["open-flame"]["detail"] == "license_expired"

    for model in ["rules", "als"]:
        result = rank(SEED_EVENTS, server.Policy().model_dump(), 40, model)
        assert unavailable.isdisjoint(row["item_id"] for row in result["items"])


def test_clips_missing_from_the_inventory_feed_fail_closed():
    partial = {clip_id: record for clip_id, record in INVENTORY.items() if clip_id != "blue-hour"}
    result = rank([], server.Policy().model_dump(), 6, inventory=partial)
    assert "blue-hour" not in result["candidate_ids"]
    assert {"item_id": "blue-hour", "reason": "unavailable", "detail": "no_record"} in result["removals"]
    ungated = rank([], server.Policy().model_dump(), 6, inventory=None)
    assert len(ungated["candidate_ids"]) == len(CATALOG)


def test_trace_contributions_and_filters():
    result = rank(SEED_EVENTS, server.Policy(exclude_seen=True, hidden=["Food"], intensity=2).model_dump())
    assert result == rank(SEED_EVENTS, server.Policy(exclude_seen=True, hidden=["Food"], intensity=2).model_dump())
    assert {"blue-hour", "deep-listening", "the-ascent", "flour-and-time"}.isdisjoint(result["candidate_ids"])
    for row in result["items"]:
        assert row["score"] == pytest.approx(sum(row["trace"].values()))


@pytest.mark.parametrize("model", ["rules", "als"])
def test_creator_cap_preserves_eligible_pool_and_handles_short_results(client, model):
    auth = session(client)
    client.post("/api/interactions", headers=auth,
                json={"item_id": "blue-hour", "event_type": "like", "event_id": "creator-cap-1"})
    payload = {"n": 3, "model_version": model}
    pool = ["blue-hour", "night-shift", "the-ascent"]
    plain = client.post("/api/recommendations", headers=auth,
                        json={**payload, "ranking_policy": {"candidate_ids": pool}})
    guarded = client.post("/api/recommendations", headers=auth,
                          json={**payload, "ranking_policy": {"candidate_ids": pool, "creator_cap": 1}})
    assert plain.status_code == guarded.status_code == 200
    assert plain.json()["candidate_ids"] == guarded.json()["candidate_ids"] == pool
    assert len(plain.json()["items"]) == 3
    assert guarded.json()["items"] == plain.json()["items"][:1]
    if model == "als":
        assert guarded.json()["model_version"] == "synthetic-als-v1"


@pytest.mark.parametrize("model", ["rules", "als"])
def test_replayed_history_uses_current_vote_and_bookmark(model):
    like = {"item_id": "blue-hour", "event_type": "like"}
    dislike = {**like, "event_type": "dislike"}
    save = {**like, "event_type": "save"}
    unsave = {**like, "event_type": "unsave"}
    policy = server.Policy(exclude_seen=True).model_dump()
    assert rank([like, like], policy, model=model) == rank([like], policy, model=model)
    assert rank([dislike, like], policy, model=model) == rank([like], policy, model=model)
    assert rank([like, dislike], policy, model=model) == rank([dislike], policy, model=model)
    assert rank([save, save, unsave], policy, model=model) == rank([], policy, model=model)


def test_committed_contracts_match_backend():
    for name, model in (("interaction", server.Event), ("recommendations", server.Recommendation)):
        path = Path(f"packages/contracts/{name}.schema.json")
        assert json.loads(path.read_text()) == model.model_json_schema()
