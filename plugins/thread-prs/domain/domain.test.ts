import { describe, expect, it } from "vitest";
import { findCandidates, parsePrReference, type ThreadText } from "./detect.js";
import { decideByRule, newPrs } from "./linking.js";
import { parsePrKey, type PullRequestLink, type PullRequestStatus } from "./model.js";
import { pollIntervalMs, standingOf, summarize } from "./standing.js";

const text = (t: string, kind: ThreadText["kind"] = "agent", command: string | null = null): ThreadText => ({
  seq: 1,
  kind,
  text: t,
  command,
});
const keys = (texts: ThreadText[], repos?: { owner: string; repo: string }[]) =>
  findCandidates(texts, repos).map((c) => c.prKey);

describe("findCandidates", () => {
  it("finds full URLs, with suffixes, as one canonical key", () => {
    expect(
      keys([
        text(
          "PR https://github.com/Chili-Piper/chili-metrics/pull/97 and its files https://github.com/Chili-Piper/chili-metrics/pull/97/files",
        ),
      ]),
    ).toEqual(["github.com/chili-piper/chili-metrics#97"]);
  });

  it("finds API URLs and owner/repo#n references", () => {
    expect(
      keys([
        text(
          "see https://api.github.com/repos/Chili-Piper/core-domain/pulls/602 and Chili-Piper/edge#12",
        ),
      ]),
    ).toEqual(["github.com/chili-piper/core-domain#602", "github.com/chili-piper/edge#12"]);
  });

  it("takes a bare #n only with one repo in context", () => {
    expect(keys([text("CI fixed on #97, see Chili-Piper/chili-metrics#97")])).toEqual([
      "github.com/chili-piper/chili-metrics#97",
    ]);
    expect(keys([text("fixed in PR 98")], [{ owner: "Chili-Piper", repo: "chili-metrics" }])).toEqual([
      "github.com/chili-piper/chili-metrics#98",
    ]);
    expect(keys([text("fixed in #98")])).toEqual([]);
    expect(
      keys([text("A#1 and B#2 then #3")], [
        { owner: "o", repo: "a" },
        { owner: "o", repo: "b" },
      ]),
    ).toEqual([]);
  });

  it("does not read paths or URLs as owner/repo#n", () => {
    expect(keys([text("open /Users/me/repo#3 or https://x.com/a/b#4")])).toEqual([]);
  });

  it("keeps where each match came from", () => {
    const [found] = findCandidates([
      text("https://github.com/o/r/pull/5", "command-output", "gh pr create --fill"),
    ]);
    expect(found).toMatchObject({ kind: "command-output", command: "gh pr create --fill" });
  });

  it("parses what a person pastes", () => {
    expect(parsePrReference("https://github.com/o/r/pull/7")).toEqual({
      host: "github.com",
      owner: "o",
      repo: "r",
      number: 7,
    });
    expect(parsePrReference("o/r#7")?.number).toBe(7);
    expect(parsePrReference("#7")).toBeNull();
  });

  it("round-trips keys", () => {
    expect(parsePrKey("github.com/o/r#7")).toEqual({ host: "github.com", owner: "o", repo: "r", number: 7 });
  });
});

const status = (over: Partial<PullRequestStatus>): PullRequestStatus => ({
  prKey: "github.com/o/r#1",
  url: "",
  title: "",
  author: "me",
  headRef: "b",
  openedAt: 0,
  state: "open",
  checks: "passing",
  review: "required",
  mergeable: "clean",
  failingChecks: 0,
  runningChecks: 0,
  fetchedAt: 0,
  changedAt: 0,
  ...over,
});

describe("standingOf", () => {
  it("is done when merged or closed", () => {
    expect(standingOf(status({ state: "merged" }))).toBe("done");
    expect(standingOf(status({ state: "closed", checks: "failing" }))).toBe("done");
  });
  it("needs me for failures, requested changes, conflicts and drafts", () => {
    expect(standingOf(status({ checks: "failing" }))).toBe("needs-me");
    expect(standingOf(status({ review: "changes_requested" }))).toBe("needs-me");
    expect(standingOf(status({ mergeable: "conflicts" }))).toBe("needs-me");
    expect(standingOf(status({ state: "draft" }))).toBe("needs-me");
  });
  it("needs me to merge an approved, clean PR", () => {
    expect(standingOf(status({ review: "approved" }))).toBe("needs-me");
    expect(standingOf(status({ review: "approved", checks: "pending" }))).toBe("waiting-on-others");
  });
  it("waits on others while in review or CI", () => {
    expect(standingOf(status({}))).toBe("waiting-on-others");
    expect(standingOf(status({ checks: "pending" }))).toBe("waiting-on-others");
  });
  it("polls fast while something moves, never once settled", () => {
    expect(pollIntervalMs(status({ checks: "pending" }))).toBe(30_000);
    expect(pollIntervalMs(status({}))).toBe(300_000);
    expect(pollIntervalMs(status({ state: "merged" }))).toBeNull();
  });
});

const link = (prKey: string, over: Partial<PullRequestLink> = {}): PullRequestLink => ({
  threadId: "thr_a",
  prKey,
  source: "detected",
  role: "ours",
  decidedBy: "rule",
  reason: null,
  linkedAt: 0,
  dismissedAt: null,
  ...over,
});

describe("summarize", () => {
  it("counts only own, not dismissed PRs; the worst standing wins", () => {
    const statuses = new Map([
      ["a", status({ prKey: "a", checks: "failing", changedAt: 5 })],
      ["b", status({ prKey: "b", changedAt: 9 })],
      ["c", status({ prKey: "c", state: "merged" })],
    ]);
    const summary = summarize(
      [link("a"), link("b"), link("c", { role: "mentioned" }), link("d"), link("e", { dismissedAt: 1 })],
      statuses,
    );
    expect(summary).toEqual({
      standing: "needs-me",
      needsMe: 1,
      waitingOnOthers: 1,
      done: 0,
      unknown: 1,
      changedAt: 9,
    });
  });
  it("is empty without own PRs", () => {
    expect(summarize([], new Map()).standing).toBeNull();
  });
});

describe("linking", () => {
  const found = findCandidates([
    text("https://github.com/o/r/pull/5", "command-output", "gh pr create --fill"),
    text("upstream fix https://github.com/x/y/pull/9"),
  ]);

  it("leaves out PRs the thread already has, dismissed ones included", () => {
    expect(newPrs(found, [link("github.com/x/y#9", { dismissedAt: 1 })]).map((p) => p.prKey)).toEqual([
      "github.com/o/r#5",
    ]);
  });

  it("decides a PR the thread opened without the judge", () => {
    const [opened, mentioned] = newPrs(found, []);
    expect(decideByRule(opened!)).toMatchObject({ role: "ours" });
    expect(decideByRule(mentioned!)).toBeNull();
  });
});
