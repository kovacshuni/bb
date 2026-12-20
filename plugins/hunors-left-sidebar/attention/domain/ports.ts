import type { DoneForNowMark, ThreadId } from "./model.js";
import type { MarksChange } from "./attention.js";

/** Where marks are kept. */
export interface MarksRepository {
  all(): DoneForNowMark[];
  /** Applies the whole change atomically. */
  save(change: MarksChange): void;
}

/** bb's thread tree, as far as the attention domain needs it. */
export interface ThreadTree {
  /** Every thread below the given one, archived ones left out. */
  descendantsOf(threadId: ThreadId): Promise<ThreadId[]>;
}

/** Tells every open window what changed. */
export interface MarksPublisher {
  publish(change: MarksChange): void;
}
