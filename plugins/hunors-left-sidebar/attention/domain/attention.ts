import type {
  Attention,
  DoneForNowMark,
  Instant,
  MarksById,
  ThreadActivity,
  ThreadId,
} from "./model.js";

const BUSY_STATUSES: ReadonlySet<string> = new Set([
  "starting",
  "active",
  "stopping",
]);

export function isBusy(activity: ThreadActivity): boolean {
  return BUSY_STATUSES.has(activity.status);
}

/**
 * The one rule: a thread is done for now only while I marked it so and
 * nothing has happened in it since. Work running in it, a question waiting
 * for me, or anything new after the mark means it needs me again.
 */
export function attentionOf(
  mark: DoneForNowMark | undefined,
  activity: ThreadActivity,
): Attention {
  if (mark === undefined) return "needs-me";
  if (isBusy(activity)) return "needs-me";
  if (activity.hasPendingInteraction) return "needs-me";
  if (activity.latestAttentionAt > mark.since) return "needs-me";
  return "done-for-now";
}

/** The only two ways to change attention. */
export type AttentionCommand =
  | { type: "mark-done-for-now"; threadIds: readonly ThreadId[]; at: Instant }
  | { type: "mark-needs-me"; threadIds: readonly ThreadId[] };

/** What changed: sent to storage and to every open window. */
export interface MarksChange {
  upserted: readonly DoneForNowMark[];
  removed: readonly ThreadId[];
}

/**
 * Applies a command to the current marks. Marking done for now always
 * (re)starts the mark at `at`, so a mark that went stale can be renewed.
 */
export function decide(
  command: AttentionCommand,
  current: MarksById,
): MarksChange {
  const ids = [...new Set(command.threadIds)];
  if (command.type === "mark-done-for-now") {
    return {
      upserted: ids.map((threadId) => ({ threadId, since: command.at })),
      removed: [],
    };
  }
  return {
    upserted: [],
    removed: ids.filter((threadId) => current.has(threadId)),
  };
}

export function applyChange(
  current: MarksById,
  change: MarksChange,
): Map<ThreadId, DoneForNowMark> {
  const next = new Map(current);
  for (const id of change.removed) next.delete(id);
  for (const mark of change.upserted) next.set(mark.threadId, mark);
  return next;
}

export function isEmptyChange(change: MarksChange): boolean {
  return change.upserted.length === 0 && change.removed.length === 0;
}
