import type {
  Instant,
  PrKey,
  PrStanding,
  PullRequestLink,
  PullRequestStatus,
} from "./model.js";

/**
 * Where a PR stands for me. Anything I must act on (a failure, requested
 * changes, a conflict, a draft to finish, an approved PR to merge) needs me;
 * an open PR otherwise waits on reviewers or CI; merged or closed is done.
 */
export function standingOf(status: PullRequestStatus): PrStanding {
  if (status.state === "merged" || status.state === "closed") return "done";
  if (status.state === "draft") return "needs-me";
  if (status.checks === "failing") return "needs-me";
  if (status.review === "changes_requested") return "needs-me";
  if (status.mergeable === "conflicts") return "needs-me";
  if (
    status.review === "approved" &&
    status.mergeable === "clean" &&
    (status.checks === "passing" || status.checks === "none")
  ) {
    return "needs-me";
  }
  return "waiting-on-others";
}

/** One thread's PRs in a sentence-sized form, for the sidebar and others. */
export interface ThreadPrSummary {
  /** The worst standing among the thread's own PRs; null with none. */
  standing: PrStanding | null;
  needsMe: number;
  waitingOnOthers: number;
  done: number;
  /** Own PRs not fetched yet. */
  unknown: number;
  /** Last change of any own PR's status; null with none. */
  changedAt: Instant | null;
}

/** Only the thread's own, not dismissed PRs count. */
export function summarize(
  links: readonly PullRequestLink[],
  statuses: ReadonlyMap<PrKey, PullRequestStatus>,
): ThreadPrSummary {
  const summary: ThreadPrSummary = {
    standing: null,
    needsMe: 0,
    waitingOnOthers: 0,
    done: 0,
    unknown: 0,
    changedAt: null,
  };
  for (const link of links) {
    if (link.role !== "ours" || link.dismissedAt !== null) continue;
    const status = statuses.get(link.prKey);
    if (status === undefined) {
      summary.unknown += 1;
      continue;
    }
    const standing = standingOf(status);
    if (standing === "needs-me") summary.needsMe += 1;
    else if (standing === "waiting-on-others") summary.waitingOnOthers += 1;
    else summary.done += 1;
    summary.changedAt = Math.max(summary.changedAt ?? 0, status.changedAt);
  }
  summary.standing =
    summary.needsMe > 0
      ? "needs-me"
      : summary.waitingOnOthers > 0
        ? "waiting-on-others"
        : summary.done > 0
          ? "done"
          : null;
  return summary;
}

/**
 * A fresh fetch merged into what was known: `changedAt` moves only when
 * something I would see changed.
 */
export function mergeStatus(
  previous: PullRequestStatus | undefined,
  fetched: PullRequestStatus,
): { status: PullRequestStatus; changed: boolean } {
  if (previous === undefined) return { status: fetched, changed: true };
  const same =
    previous.title === fetched.title &&
    previous.state === fetched.state &&
    previous.checks === fetched.checks &&
    previous.review === fetched.review &&
    previous.mergeable === fetched.mergeable &&
    previous.headRef === fetched.headRef &&
    previous.failingChecks === fetched.failingChecks &&
    previous.runningChecks === fetched.runningChecks;
  return same
    ? { status: { ...fetched, changedAt: previous.changedAt }, changed: false }
    : { status: { ...fetched, changedAt: fetched.fetchedAt }, changed: true };
}

/** How often a PR is re-checked; null: no longer polled. */
export function pollIntervalMs(status: PullRequestStatus): number | null {
  if (status.state === "merged" || status.state === "closed") return null;
  if (status.checks === "pending" || status.mergeable === "unknown") {
    return 30_000;
  }
  return 5 * 60_000;
}
