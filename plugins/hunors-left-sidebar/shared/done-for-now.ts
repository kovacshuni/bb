import { z } from "zod";

/**
 * "Done for now": the thread is not waiting for the user. Its provider icon
 * in the sidebar turns grey. It can need the user again later.
 */

/** Realtime channel carrying the full done-for-now set after every change. */
export const DONE_FOR_NOW_CHANGED_CHANNEL = "done-for-now-changed";

/** A done-for-now thread id mapped to when it was marked (ISO time). */
export const doneForNowMapSchema = z.record(z.string().min(1), z.string());
export type DoneForNowMap = z.infer<typeof doneForNowMapSchema>;

export const doneForNowChangedSignalSchema = z
  .object({ doneForNow: doneForNowMapSchema })
  .strict();

/** Most thread ids one setDoneForNow call may touch. */
export const MAX_DONE_FOR_NOW_BATCH = 2000;
