import type { Candidate } from "./detect.js";
import type {
  Instant,
  LinkRole,
  PrKey,
  PullRequestLink,
  PullRequestStatus,
  ThreadId,
} from "./model.js";

/** Every place one new PR was found in a thread, grouped. */
export interface NewPr {
  prKey: PrKey;
  occurrences: Candidate[];
}

const MAX_OCCURRENCES = 4;

/**
 * Groups candidates by PR and leaves out every PR the thread already has a
 * link for, including dismissed ones: detection never re-adds those.
 */
export function newPrs(
  candidates: readonly Candidate[],
  existing: readonly PullRequestLink[],
): NewPr[] {
  const known = new Set(existing.map((link) => link.prKey));
  const grouped = new Map<PrKey, Candidate[]>();
  for (const candidate of candidates) {
    if (known.has(candidate.prKey)) continue;
    const list = grouped.get(candidate.prKey);
    if (list) {
      if (list.length < MAX_OCCURRENCES) list.push(candidate);
    } else grouped.set(candidate.prKey, [candidate]);
  }
  return [...grouped].map(([prKey, occurrences]) => ({ prKey, occurrences }));
}

export interface RoleDecision {
  prKey: PrKey;
  role: Exclude<LinkRole, "unsure">;
  reason: string;
}

const GH_PR_CREATE = /\bgh\s+pr\s+create\b/;

/**
 * Cases clear enough to need no judge: the thread opened the PR itself
 * (it shows up in the output of its own `gh pr create`).
 */
export function decideByRule(pr: NewPr): RoleDecision | null {
  const opened = pr.occurrences.some(
    (o) => o.kind === "command-output" && o.command !== null && GH_PR_CREATE.test(o.command),
  );
  return opened
    ? { prKey: pr.prKey, role: "ours", reason: "Opened in this thread (gh pr create)." }
    : null;
}

/** A PR the thread already has, told to the judge as context. */
export interface KnownPr {
  prKey: PrKey;
  title: string;
  role: LinkRole;
  state: PullRequestStatus["state"] | null;
}

/** What the judge is told about one PR. */
export interface JudgeCase {
  prKey: PrKey;
  title: string;
  author: string | null;
  authorIsMe: boolean;
  /** Opened after the thread started. */
  openedDuringThread: boolean | null;
  headRef: string | null;
  state: PullRequestStatus["state"];
  occurrences: { kind: Candidate["kind"]; command: string | null; snippet: string }[];
}

export function judgeCase(
  pr: NewPr,
  status: PullRequestStatus,
  me: string | null,
  threadStartedAt: Instant,
): JudgeCase {
  return {
    prKey: pr.prKey,
    title: status.title,
    author: status.author,
    authorIsMe:
      me !== null && status.author !== null && status.author.toLowerCase() === me.toLowerCase(),
    openedDuringThread: status.openedAt === null ? null : status.openedAt >= threadStartedAt,
    headRef: status.headRef,
    state: status.state,
    occurrences: pr.occurrences.map((o) => ({
      kind: o.kind,
      command: o.command,
      snippet: o.snippet,
    })),
  };
}

export function newLink(
  threadId: ThreadId,
  prKey: PrKey,
  decision: { role: LinkRole; decidedBy: PullRequestLink["decidedBy"]; reason: string | null },
  source: PullRequestLink["source"],
  at: Instant,
): PullRequestLink {
  return {
    threadId,
    prKey,
    source,
    role: decision.role,
    decidedBy: decision.decidedBy,
    reason: decision.reason,
    linkedAt: at,
    dismissedAt: null,
  };
}
