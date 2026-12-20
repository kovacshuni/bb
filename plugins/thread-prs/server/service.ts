import { findCandidates, parsePrReference } from "../domain/detect.js";
import {
  decideByRule,
  judgeCase,
  newLink,
  type KnownPr,
  newPrs,
  type NewPr,
  type RoleDecision,
} from "../domain/linking.js";
import {
  parsePrKey,
  prKey,
  type Instant,
  type PrKey,
  type PullRequestLink,
  type PullRequestStatus,
  type ThreadId,
} from "../domain/model.js";
import type {
  GitHub,
  Notifier,
  RelevanceJudge,
  Repository,
  ThreadReader,
} from "../domain/ports.js";
import { mergeStatus, pollIntervalMs, standingOf, summarize, type ThreadPrSummary } from "../domain/standing.js";
import { JudgeError } from "./judge.js";

export interface Log {
  info(message: string): void;
  warn(message: string): void;
}

export class RefusedError extends Error {}

/** A thread's PRs as every surface shows them. */
export interface ThreadView {
  summary: ThreadPrSummary;
  pullRequests: {
    prKey: PrKey;
    repo: string;
    number: number;
    url: string;
    title: string;
    author: string | null;
    role: PullRequestLink["role"];
    source: PullRequestLink["source"];
    decidedBy: PullRequestLink["decidedBy"];
    reason: string | null;
    state: PullRequestStatus["state"] | null;
    checks: PullRequestStatus["checks"] | null;
    review: PullRequestStatus["review"] | null;
    mergeable: PullRequestStatus["mergeable"] | null;
    failingChecks: number;
    runningChecks: number;
    standing: ReturnType<typeof standingOf> | null;
  }[];
}

/** The application service: events, RPC, CLI and the poller all go through here. */
export class ThreadPrsService {
  private readonly scans = new Map<ThreadId, Promise<void>>();

  constructor(
    private readonly repo: Repository,
    private readonly github: GitHub,
    private readonly judge: RelevanceJudge,
    private readonly reader: ThreadReader,
    private readonly notifier: Notifier,
    private readonly log: Log,
    private readonly now: () => Instant = Date.now,
  ) {}

  // ---- reading ----

  view(threadIds: readonly ThreadId[]): Record<ThreadId, ThreadView> {
    const links = this.repo.linksOf(threadIds).filter((l) => l.dismissedAt === null);
    const statuses = this.repo.statuses([...new Set(links.map((l) => l.prKey))]);
    const out: Record<ThreadId, ThreadView> = {};
    for (const threadId of threadIds) {
      const own = links.filter((l) => l.threadId === threadId);
      out[threadId] = {
        summary: summarize(own, statuses),
        pullRequests: own.map((link) => {
          const ref = parsePrKey(link.prKey);
          const status = statuses.get(link.prKey);
          return {
            prKey: link.prKey,
            repo: ref ? `${ref.owner}/${ref.repo}` : link.prKey,
            number: ref?.number ?? 0,
            url: status?.url ?? (ref ? `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}` : ""),
            title: status?.title ?? "",
            author: status?.author ?? null,
            role: link.role,
            source: link.source,
            decidedBy: link.decidedBy,
            reason: link.reason,
            state: status?.state ?? null,
            checks: status?.checks ?? null,
            review: status?.review ?? null,
            mergeable: status?.mergeable ?? null,
            failingChecks: status?.failingChecks ?? 0,
            runningChecks: status?.runningChecks ?? 0,
            standing: status ? standingOf(status) : null,
          };
        }),
      };
    }
    return out;
  }

  // ---- manual commands ----

  async link(threadId: ThreadId, reference: string): Promise<PrKey> {
    const ref = parsePrReference(reference);
    if (ref === null) {
      throw new RefusedError(
        "Not a pull request reference: give a URL like https://github.com/owner/repo/pull/12 or owner/repo#12.",
      );
    }
    const key = prKey(ref);
    const fetched = (await this.github.fetch([ref], this.now())).get(key);
    if (!fetched) throw new RefusedError(`${key} is not a pull request GitHub shows to you.`);
    this.saveFetched(fetched);
    this.repo.saveLink(
      newLink(threadId, key, { role: "ours", decidedBy: "manual", reason: null }, "manual", this.now()),
    );
    this.notifier.threadsChanged([threadId]);
    return key;
  }

  /** A link I added goes away; a detected one is dismissed so detection never re-adds it. */
  unlink(threadId: ThreadId, key: PrKey): void {
    const link = this.repo.linksOf([threadId]).find((l) => l.prKey === key);
    if (link === undefined) throw new RefusedError(`${key} is not linked to this thread.`);
    if (link.source === "manual") this.repo.deleteLink(threadId, key);
    else this.repo.saveLink({ ...link, dismissedAt: this.now() });
    this.notifier.threadsChanged([threadId]);
  }

  setRole(threadId: ThreadId, key: PrKey, role: "ours" | "mentioned"): void {
    const link = this.repo.linksOf([threadId]).find((l) => l.prKey === key);
    if (link === undefined) throw new RefusedError(`${key} is not linked to this thread.`);
    this.repo.saveLink({ ...link, role, decidedBy: "manual", reason: null, dismissedAt: null });
    this.notifier.threadsChanged([threadId]);
  }

  /** Resolves any reference form to the key of a PR linked to the thread. */
  resolveLinked(threadId: ThreadId, reference: string): PrKey {
    const ref = parsePrReference(reference);
    const key = ref ? prKey(ref) : reference.trim().toLowerCase();
    if (!this.repo.linksOf([threadId]).some((l) => l.prKey === key)) {
      throw new RefusedError(`${reference} is not linked to this thread.`);
    }
    return key;
  }

  // ---- detection ----

  /** Scans what the thread wrote since the last scan. One scan per thread at a time. */
  scanThread(threadId: ThreadId, fromStart = false): Promise<void> {
    const previous = this.scans.get(threadId) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(() => this.scanOnce(threadId, fromStart));
    this.scans.set(threadId, next);
    void next.finally(() => {
      if (this.scans.get(threadId) === next) this.scans.delete(threadId);
    });
    return next;
  }

  private async scanOnce(threadId: ThreadId, fromStart: boolean): Promise<void> {
    const after = fromStart ? 0 : this.repo.scanCursor(threadId);
    const { texts, lastSeq } = await this.reader.textsSince(threadId, after);
    const existing = this.repo.linksOf([threadId]);
    const threadRepos = [
      ...new Map(
        existing
          .filter((l) => l.role === "ours" && l.dismissedAt === null)
          .map((l) => parsePrKey(l.prKey))
          .filter((r) => r !== null)
          .map((r) => [`${r.owner}/${r.repo}`.toLowerCase(), { owner: r.owner, repo: r.repo }]),
      ).values(),
    ];
    const prs = newPrs(findCandidates(texts, threadRepos), existing);
    if (prs.length > 0) {
      // A GitHub failure throws before the cursor moves, so the next scan retries.
      const fetched = await this.github.fetch(
        prs.map((pr) => parsePrKey(pr.prKey)!),
        this.now(),
      );
      const real = prs.filter((pr) => fetched.get(pr.prKey));
      for (const pr of real) this.saveFetched(fetched.get(pr.prKey)!);
      await this.decideAndLink(threadId, real, fetched);
    }
    if (lastSeq > after || fromStart) this.repo.saveScanCursor(threadId, lastSeq);
  }

  private async decideAndLink(
    threadId: ThreadId,
    prs: readonly NewPr[],
    statuses: ReadonlyMap<PrKey, PullRequestStatus | null>,
  ): Promise<void> {
    if (prs.length === 0) return;
    const at = this.now();
    const decided = new Map<PrKey, { decision: RoleDecision; by: "rule" | "ai" }>();
    for (const pr of prs) {
      const decision = decideByRule(pr);
      if (decision) decided.set(pr.prKey, { decision, by: "rule" });
    }
    const undecided = prs.filter((pr) => !decided.has(pr.prKey));
    let judgeFailure: string | null = null;
    if (undecided.length > 0) {
      const thread = await this.reader.thread(threadId);
      const me = await this.github.viewer();
      const judging = new Set(undecided.map((pr) => pr.prKey));
      // What the thread already has, plus what a rule settled in this run.
      const existing = this.repo
        .linksOf([threadId])
        .filter((l) => l.dismissedAt === null && !judging.has(l.prKey));
      const existingStatuses = this.repo.statuses(existing.map((l) => l.prKey));
      const known: KnownPr[] = [
        ...existing.map((l) => ({
          prKey: l.prKey,
          title: existingStatuses.get(l.prKey)?.title ?? "",
          role: l.role,
          state: existingStatuses.get(l.prKey)?.state ?? null,
        })),
        ...[...decided.values()].map(({ decision }) => ({
          prKey: decision.prKey,
          title: statuses.get(decision.prKey)?.title ?? "",
          role: decision.role,
          state: statuses.get(decision.prKey)?.state ?? null,
        })),
      ];
      try {
        const decisions = await this.judge.judge(
          { title: thread?.title ?? threadId, known },
          undecided.map((pr) => judgeCase(pr, statuses.get(pr.prKey)!, me, thread?.createdAt ?? 0)),
        );
        for (const decision of decisions) decided.set(decision.prKey, { decision, by: "ai" });
      } catch (e) {
        judgeFailure = e instanceof JudgeError ? e.message : String(e);
        this.log.warn(`judging PRs of ${threadId} failed: ${judgeFailure}`);
      }
    }
    for (const pr of prs) {
      const hit = decided.get(pr.prKey);
      this.repo.saveLink(
        newLink(
          threadId,
          pr.prKey,
          hit
            ? { role: hit.decision.role, decidedBy: hit.by, reason: hit.decision.reason }
            : { role: "unsure", decidedBy: "ai", reason: judgeFailure ?? "The judge gave no answer." },
          "detected",
          at,
        ),
      );
    }
    this.notifier.threadsChanged([threadId]);
  }

  /**
   * The Refresh button: scan what is new, judge again what was left unsure
   * (the Claude API was unreachable), and fetch every linked PR's status now.
   */
  async refreshThread(threadId: ThreadId): Promise<void> {
    await this.scanThread(threadId);
    await this.rejudgeUnsure(threadId);
    const keys = this.repo
      .linksOf([threadId])
      .filter((l) => l.dismissedAt === null)
      .map((l) => l.prKey);
    if (keys.length > 0) {
      const fetched = await this.github.fetch(
        keys.map((key) => parsePrKey(key)).filter((r) => r !== null),
        this.now(),
      );
      for (const status of fetched.values()) if (status) this.saveFetched(status);
    }
    this.notifier.threadsChanged([threadId]);
  }

  private async rejudgeUnsure(threadId: ThreadId): Promise<void> {
    const keys = new Set(
      this.repo
        .linksOf([threadId])
        .filter((l) => l.role === "unsure" && l.dismissedAt === null)
        .map((l) => l.prKey),
    );
    if (keys.size === 0) return;
    const { texts } = await this.reader.textsSince(threadId, 0);
    const statuses = this.repo.statuses([...keys]);
    const prs = newPrs(findCandidates(texts), []).filter(
      (pr) => keys.has(pr.prKey) && statuses.has(pr.prKey),
    );
    await this.decideAndLink(threadId, prs, statuses);
  }

  // ---- polling ----

  /** Re-fetches every linked PR that is due, in batches, and tells windows what changed. */
  async poll(): Promise<void> {
    const now = this.now();
    const keys = this.repo.pollablePrKeys();
    const statuses = this.repo.statuses(keys);
    const due = keys.filter((key) => {
      const status = statuses.get(key);
      if (status === undefined) return true;
      const interval = pollIntervalMs(status);
      return interval !== null && now - status.fetchedAt >= interval;
    });
    if (due.length === 0) return;
    const fetched = await this.github.fetch(
      due.map((key) => parsePrKey(key)).filter((r) => r !== null),
      now,
    );
    const changed: PrKey[] = [];
    for (const [key, status] of fetched) {
      if (status === null) continue;
      if (this.saveFetched(status)) changed.push(key);
    }
    if (changed.length > 0) {
      const threads = new Set(this.repo.linksOfPrs(changed).map((l) => l.threadId));
      this.notifier.threadsChanged([...threads]);
    }
  }

  /** Saves a fetched status; true when something I would see changed. */
  private saveFetched(fetched: PullRequestStatus): boolean {
    const previous = this.repo.statuses([fetched.prKey]).get(fetched.prKey);
    const { status, changed } = mergeStatus(previous, fetched);
    this.repo.saveStatus(status);
    return changed;
  }
}
