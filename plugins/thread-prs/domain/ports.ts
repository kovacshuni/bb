import type { ThreadText } from "./detect.js";
import type { JudgeCase, KnownPr, RoleDecision } from "./linking.js";
import type {
  Instant,
  LinkRole,
  PrKey,
  PullRequestLink,
  PullRequestRef,
  PullRequestStatus,
  ThreadId,
} from "./model.js";

/** Links and PR statuses, kept together in the plugin's own database. */
export interface Repository {
  linksOf(threadIds: readonly ThreadId[]): PullRequestLink[];
  linksOfPrs(prKeys: readonly PrKey[]): PullRequestLink[];
  saveLink(link: PullRequestLink): void;
  deleteLink(threadId: ThreadId, prKey: PrKey): void;

  statuses(prKeys: readonly PrKey[]): Map<PrKey, PullRequestStatus>;
  saveStatus(status: PullRequestStatus): void;
  /** PRs linked to any thread (not dismissed) that are still open or never fetched. */
  pollablePrKeys(): PrKey[];

  /** The last event sequence already scanned in a thread. */
  scanCursor(threadId: ThreadId): number;
  saveScanCursor(threadId: ThreadId, seq: number): void;
}

/** What GitHub knows about each PR; null when it is not a pull request. */
export interface GitHub {
  fetch(refs: readonly PullRequestRef[], now: Instant): Promise<Map<PrKey, PullRequestStatus | null>>;
  /** The login whose PRs are "mine". */
  viewer(): Promise<string | null>;
}

/** Decides, for PRs no rule settles, whether the thread works on them. */
export interface RelevanceJudge {
  /** `known`: the thread's pull requests so far, own and mentioned, with their state. */
  judge(
    thread: { title: string; known: readonly KnownPr[] },
    cases: readonly JudgeCase[],
  ): Promise<RoleDecision[]>;
}

/** A thread's text as bb stores it. */
export interface ThreadReader {
  thread(threadId: ThreadId): Promise<{ title: string; createdAt: Instant } | null>;
  /** Texts after `afterSeq`, oldest first, and the last sequence read. */
  textsSince(threadId: ThreadId, afterSeq: number): Promise<{ texts: ThreadText[]; lastSeq: number }>;
}

/** Tells every window that these threads' PRs changed. */
export interface Notifier {
  threadsChanged(threadIds: readonly ThreadId[]): void;
}

export type { LinkRole };
