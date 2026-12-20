/**
 * The thread pull requests domain: which GitHub pull requests belong to a
 * thread, and where each one stands. Pure types and rules; nothing here
 * imports bb, GitHub or Claude.
 */

export type ThreadId = string;

/** Epoch milliseconds. */
export type Instant = number;

/** A pull request's identity. */
export interface PullRequestRef {
  host: string; // "github.com"
  owner: string;
  repo: string;
  number: number;
}

/** A ref written as one string: "github.com/Chili-Piper/chili-metrics#97". */
export type PrKey = string;

export function prKey(ref: PullRequestRef): PrKey {
  return `${ref.host.toLowerCase()}/${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}#${ref.number}`;
}

export function parsePrKey(key: PrKey): PullRequestRef | null {
  const match = /^([^/\s]+)\/([^/\s]+)\/([^/#\s]+)#(\d+)$/.exec(key);
  if (!match) return null;
  return {
    host: match[1]!,
    owner: match[2]!,
    repo: match[3]!,
    number: Number(match[4]),
  };
}

/** How a link came to be. */
export type LinkSource = "manual" | "detected";

/**
 * Whether the thread works on the PR (`ours`), only refers to it
 * (`mentioned`), or nobody could tell yet (`unsure`: the judge was not
 * reachable; retried later).
 */
export type LinkRole = "ours" | "mentioned" | "unsure";

/** Who set the role. */
export type DecidedBy = "rule" | "ai" | "manual";

/** "This thread is about this PR." */
export interface PullRequestLink {
  threadId: ThreadId;
  prKey: PrKey;
  source: LinkSource;
  role: LinkRole;
  decidedBy: DecidedBy;
  /** One short sentence: why the role was chosen. */
  reason: string | null;
  linkedAt: Instant;
  /** Set when I removed a detected link, so detection never adds it again. */
  dismissedAt: Instant | null;
}

export type PrState = "draft" | "open" | "merged" | "closed";
export type ChecksState = "pending" | "passing" | "failing" | "none";
export type ReviewState =
  | "required"
  | "approved"
  | "changes_requested"
  | "none";
export type MergeableState = "clean" | "conflicts" | "unknown";

/** What GitHub says about a PR, at `fetchedAt`. */
export interface PullRequestStatus {
  prKey: PrKey;
  url: string;
  title: string;
  author: string | null;
  headRef: string | null;
  openedAt: Instant | null;
  state: PrState;
  checks: ChecksState;
  review: ReviewState;
  mergeable: MergeableState;
  /** Checks on the head commit that failed, and that are still running. */
  failingChecks: number;
  runningChecks: number;
  fetchedAt: Instant;
  /** Last time any field above (besides fetchedAt) changed. */
  changedAt: Instant;
}

/** Where a PR stands, from my point of view. */
export type PrStanding = "needs-me" | "waiting-on-others" | "done";
