/**
 * The attention domain: does a thread need me?
 *
 * Pure types and rules. Nothing here imports bb: threads are only referenced
 * by id, and what we know about a thread's activity comes in as a value.
 */

/** A bb thread we point at. We never own threads. */
export type ThreadId = string;

/** Epoch milliseconds, the unit bb uses for thread times. */
export type Instant = number;

/** Whether a thread is waiting for me. `needs-me` is the default. */
export type Attention = "needs-me" | "done-for-now";

/**
 * I said a thread is done for now. It holds only until the thread has new
 * activity after `since`; see `attentionOf`.
 */
export interface DoneForNowMark {
  threadId: ThreadId;
  since: Instant;
}

/** bb's execution status; unknown values count as idle. */
export type ThreadStatus = string;

/** The facts about a thread the rule needs, taken from bb. */
export interface ThreadActivity {
  status: ThreadStatus;
  /** The agent is blocked on me: an approval or a question. */
  hasPendingInteraction: boolean;
  /** bb's "something new happened" time; it drives the unread dot. */
  latestAttentionAt: Instant;
}

export type MarksById = ReadonlyMap<ThreadId, DoneForNowMark>;
