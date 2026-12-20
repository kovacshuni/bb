import { z } from "zod";
import type { MarksChange } from "./attention.js";
import type { DoneForNowMark } from "./model.js";

/**
 * How marks travel between server and windows (RPC results and realtime).
 * Kept beside the domain so both ends share one definition.
 */

export const MARKS_CHANGED_CHANNEL = "attention-marks-changed";

/** Most thread ids one command may touch. */
export const MAX_THREAD_IDS = 2000;

export const markDtoSchema = z
  .object({
    threadId: z.string().min(1),
    since: z.number().int().nonnegative(),
  })
  .strict();
export type MarkDto = z.infer<typeof markDtoSchema>;

export const marksChangeDtoSchema = z
  .object({
    upserted: z.array(markDtoSchema),
    removed: z.array(z.string().min(1)),
  })
  .strict();
export type MarksChangeDto = z.infer<typeof marksChangeDtoSchema>;

export const threadIdsSchema = z
  .array(z.string().min(1))
  .min(1)
  .max(MAX_THREAD_IDS);

export function changeToDto(change: MarksChange): MarksChangeDto {
  return {
    upserted: change.upserted.map((mark) => ({ ...mark })),
    removed: [...change.removed],
  };
}

export function changeFromDto(dto: MarksChangeDto): MarksChange {
  return { upserted: dto.upserted, removed: dto.removed };
}

export function marksFromDto(dtos: readonly MarkDto[]): DoneForNowMark[] {
  return dtos.map((dto) => ({ threadId: dto.threadId, since: dto.since }));
}
