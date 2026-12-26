import type { Event, Kind, Ranking } from "./rank";

/** Choices a viewer makes on purpose. Playback telemetry (play, finish) is not offered for undo. */
export const undoableKinds: readonly Kind[] = ["like", "dislike", "save", "unsave", "skip"];
export const undoLabels: Partial<Record<Kind, string>> = {
  like: "like", dislike: "dislike", save: "save", unsave: "removal from saved clips", skip: "skip",
};

export type FeedbackLog = { events: Event[]; snapshot: Event[]; ranking?: Ranking };

export type UndoTarget = {
  index: number;
  event: Event;
  /** True when the event is part of the snapshot that ranked the visible queue. */
  applied: boolean;
};

/**
 * The most recent undoable event. Events before `locked` were already accepted by the local API,
 * which has no delete route, so they stay in the log and are never offered.
 */
export function lastUndoable(log: FeedbackLog, locked = 0): UndoTarget | undefined {
  for (let index = log.events.length - 1; index >= locked; index--) {
    const event = log.events[index];
    if (undoableKinds.includes(event.event_type)) {
      return { index, event, applied: index < log.snapshot.length && log.snapshot[index]?.event_id === event.event_id };
    }
  }
  return undefined;
}

/**
 * Removes the most recent undoable event. When the event had already ranked the queue, it also leaves
 * the snapshot and the cached ranking is cleared so the queue is recomputed from the corrected history.
 * A pending event leaves only the event log, because it has not changed the queue yet.
 */
export function undoLastFeedback<T extends FeedbackLog>(log: T, locked = 0): { log: T; undone: UndoTarget } | null {
  const target = lastUndoable(log, locked);
  if (!target) return null;
  const events = log.events.filter((_, index) => index !== target.index);
  if (!target.applied) return { log: { ...log, events }, undone: target };
  const snapshot = log.snapshot.filter((event) => event.event_id !== target.event.event_id);
  return { log: { ...log, events, snapshot, ranking: undefined }, undone: target };
}
