import { describe, expect, it } from "vitest";
import { lastUndoable, undoLastFeedback, type FeedbackLog } from "./feedback-undo";
import { defaults, demoCreatorCap, personas, rank, seedEvents, type Event, type Kind, type Policy } from "./rank";

const queueSize = 12;
let counter = 0;
const event = (item_id: string, event_type: Kind): Event => ({ item_id, event_type, event_id: `e${String(++counter).padStart(4, "0")}` });
const history = (signals: [string, Kind][]) => signals.map(([id, kind]) => event(id, kind));
const seed = () => seedEvents.map(({ item_id, event_type }) => event(item_id, event_type));
const persona = (id: string): Partial<Policy> => {
  const entry = personas.find((option) => option.id === id)!;
  return { interests: entry.interests, exploration: entry.exploration };
};

type Fixture = { name: string; base: () => Event[]; policy?: Partial<Policy>; action: [string, Kind]; freeze?: boolean };
const fixtures: Fixture[] = [
  { name: "like on a cold start", base: () => [], action: ["blue-hour", "like"] },
  { name: "dislike on a cold start", base: () => [], action: ["blue-hour", "dislike"] },
  { name: "skip on a cold start", base: () => [], action: ["night-shift", "skip"] },
  { name: "save on a cold start", base: () => [], action: ["the-ascent", "save"] },
  { name: "like after the seeded session", base: seed, action: ["copper-traces", "like"] },
  { name: "dislike after the seeded session", base: seed, action: ["wild-water", "dislike"] },
  { name: "skip after the seeded session", base: seed, action: ["first-pour", "skip"] },
  { name: "save after the seeded session", base: seed, action: ["clay-in-motion", "save"] },
  { name: "unsave of a saved clip", base: () => history([["clay-in-motion", "save"], ["blue-hour", "finish"]]), action: ["clay-in-motion", "unsave"] },
  { name: "like that replaced a dislike", base: () => history([["market-colors", "dislike"], ["blue-hour", "play"]]), action: ["market-colors", "like"] },
  { name: "dislike that replaced a like", base: () => history([["solo-court", "like"], ["blue-hour", "finish"]]), action: ["solo-court", "dislike"] },
  { name: "like with Documentary Fan interests", base: seed, policy: persona("focused"), action: ["molten-form", "like"] },
  { name: "dislike with Curious Explorer exploration", base: seed, policy: persona("curious"), action: ["the-fold", "dislike"] },
  { name: "skip with seen clips excluded", base: seed, policy: { exclude_seen: true }, action: ["blue-break", "skip"] },
  { name: "dislike with seen clips excluded", base: seed, policy: { exclude_seen: true }, action: ["lantern-hours", "dislike"] },
  { name: "like with a frozen candidate pool", base: seed, freeze: true, action: ["orange-ink", "like"] },
  { name: "like with the creator cap", base: seed, policy: { creator_cap: demoCreatorCap }, action: ["pick-and-place", "like"] },
  { name: "dislike with a hidden genre", base: seed, policy: { hidden: ["Sports"] }, action: ["fern-journal", "dislike"] },
  { name: "like with the calm intensity cap", base: seed, policy: { intensity: 1 }, action: ["still-in-the-reeds", "like"] },
  { name: "save with no exploration or diversity penalty", base: seed, policy: { exploration: 0, diversity_lambda: 0 }, action: ["tidepool-lens", "save"] },
];

function setup({ base, policy: patch, freeze }: Fixture) {
  const events = base();
  let policy: Policy = { ...defaults, ...patch };
  if (freeze) policy = { ...policy, candidate_ids: rank(events, policy, queueSize).candidate_ids };
  return { events, policy };
}

describe("recommendation feedback undo", () => {
  it("defines 20 distinct deterministic fixtures", () => {
    expect(fixtures).toHaveLength(20);
    expect(new Set(fixtures.map(({ name }) => name)).size).toBe(20);
  });

  it.each(fixtures)("restores the exact previous ranking after a refreshed $name", (fixture) => {
    const { events, policy } = setup(fixture);
    const before = rank(events, policy, queueSize);
    const feedback = event(...fixture.action);
    const refreshed: FeedbackLog = { events: [...events, feedback], snapshot: [...events, feedback] };
    const changed = rank(refreshed.snapshot, policy, queueSize);
    expect(changed, "the feedback should change the ranking").not.toEqual(before);

    const result = undoLastFeedback(refreshed)!;
    expect(result.undone).toMatchObject({ event: feedback, applied: true });
    expect(result.log.events).toEqual(events);
    expect(result.log.snapshot).toEqual(events);
    expect(result.log.ranking).toBeUndefined();
    expect(rank(result.log.snapshot, policy, queueSize)).toEqual(before);
  });

  it.each(fixtures)("drops a pending $name without touching the ranked snapshot", (fixture) => {
    const { events, policy } = setup(fixture);
    const before = rank(events, policy, queueSize);
    const feedback = event(...fixture.action);
    const pending: FeedbackLog = { events: [...events, feedback], snapshot: events, ranking: before };
    const result = undoLastFeedback(pending)!;
    expect(result.undone).toMatchObject({ event: feedback, applied: false });
    expect(result.log).toEqual({ events, snapshot: events, ranking: before });
  });

  it("skips playback telemetry and undoes the latest deliberate choice", () => {
    const like = event("blue-hour", "like");
    const log: FeedbackLog = { events: [like, event("blue-hour", "play"), event("blue-hour", "finish")], snapshot: [] };
    expect(lastUndoable(log)?.event).toBe(like);
    const result = undoLastFeedback(log)!;
    expect(result.log.events.map(({ event_type }) => event_type)).toEqual(["play", "finish"]);
    expect(undoLastFeedback(result.log)).toBeNull();
  });

  it("walks back several choices in reverse order", () => {
    const choices = history([["blue-hour", "like"], ["night-shift", "skip"], ["the-ascent", "save"]]);
    let log: FeedbackLog = { events: choices, snapshot: choices };
    const undone: string[] = [];
    for (let step = 0; step < 3; step++) {
      const result = undoLastFeedback(log)!;
      undone.push(result.undone.event.event_type);
      log = result.log;
    }
    expect(undone).toEqual(["save", "skip", "like"]);
    expect(log).toEqual({ events: [], snapshot: [], ranking: undefined });
    expect(undoLastFeedback(log)).toBeNull();
  });

  it("never offers events already accepted by the local API", () => {
    const sent = history([["blue-hour", "like"], ["night-shift", "dislike"]]);
    const log: FeedbackLog = { events: sent, snapshot: sent };
    expect(lastUndoable(log, 2)).toBeUndefined();
    expect(undoLastFeedback(log, 2)).toBeNull();
    const later = event("the-ascent", "skip");
    const mixed: FeedbackLog = { events: [...sent, later], snapshot: sent };
    expect(undoLastFeedback(mixed, 2)?.undone).toMatchObject({ event: later, index: 2, applied: false });
  });
});
