import { describe, expect, it } from "vitest";
import { applyChange, attentionOf, decide } from "./attention.js";
import type { DoneForNowMark, ThreadActivity } from "./model.js";

const quiet: ThreadActivity = {
  status: "idle",
  hasPendingInteraction: false,
  latestAttentionAt: 1_000,
};
const mark: DoneForNowMark = { threadId: "thr_a", since: 2_000 };

describe("attentionOf", () => {
  it("needs me when there is no mark", () => {
    expect(attentionOf(undefined, quiet)).toBe("needs-me");
  });

  it("is done for now when marked and nothing happened since", () => {
    expect(attentionOf(mark, quiet)).toBe("done-for-now");
  });

  it("needs me again once anything new happens after the mark", () => {
    expect(attentionOf(mark, { ...quiet, latestAttentionAt: 2_001 })).toBe(
      "needs-me",
    );
  });

  it.each(["starting", "active", "stopping"])(
    "needs me while work is %s in the thread",
    (status) => {
      expect(attentionOf(mark, { ...quiet, status })).toBe("needs-me");
    },
  );

  it("needs me while the agent waits on a question or approval", () => {
    expect(attentionOf(mark, { ...quiet, hasPendingInteraction: true })).toBe(
      "needs-me",
    );
  });

  it("treats unknown and finished statuses as quiet", () => {
    expect(attentionOf(mark, { ...quiet, status: "error" })).toBe(
      "done-for-now",
    );
    expect(attentionOf(mark, { ...quiet, status: "whatever" })).toBe(
      "done-for-now",
    );
  });
});

describe("decide", () => {
  const current = new Map([[mark.threadId, mark]]);

  it("marking done for now (re)starts every mark at the given time", () => {
    const change = decide(
      { type: "mark-done-for-now", threadIds: ["thr_a", "thr_b", "thr_a"], at: 5_000 },
      current,
    );
    expect(change).toEqual({
      upserted: [
        { threadId: "thr_a", since: 5_000 },
        { threadId: "thr_b", since: 5_000 },
      ],
      removed: [],
    });
  });

  it("marking needs me removes only marks that exist", () => {
    const change = decide(
      { type: "mark-needs-me", threadIds: ["thr_a", "thr_unknown"] },
      current,
    );
    expect(change).toEqual({ upserted: [], removed: ["thr_a"] });
  });

  it("applyChange removes then upserts", () => {
    const next = applyChange(current, {
      upserted: [{ threadId: "thr_b", since: 7 }],
      removed: ["thr_a"],
    });
    expect([...next.values()]).toEqual([{ threadId: "thr_b", since: 7 }]);
  });
});
