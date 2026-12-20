import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type {
  ChecksState,
  DecidedBy,
  LinkRole,
  LinkSource,
  MergeableState,
  PrKey,
  PrState,
  PullRequestLink,
  PullRequestStatus,
  ReviewState,
  ThreadId,
} from "../domain/model.js";
import type { Repository } from "../domain/ports.js";

type Database = ReturnType<BbPluginApi["storage"]["database"]>;

/** Append-only: never edit or reorder a shipped statement. */
const MIGRATIONS = [
  `CREATE TABLE pull_requests (
     pr_key     TEXT PRIMARY KEY,
     url        TEXT NOT NULL,
     title      TEXT NOT NULL,
     author     TEXT,
     head_ref   TEXT,
     opened_at  INTEGER,
     state      TEXT NOT NULL,
     checks     TEXT NOT NULL,
     review     TEXT NOT NULL,
     mergeable  TEXT NOT NULL,
     fetched_at INTEGER NOT NULL,
     changed_at INTEGER NOT NULL
   ) STRICT`,
  `CREATE TABLE thread_pull_requests (
     thread_id    TEXT NOT NULL,
     pr_key       TEXT NOT NULL,
     source       TEXT NOT NULL,
     role         TEXT NOT NULL,
     decided_by   TEXT NOT NULL,
     reason       TEXT,
     linked_at    INTEGER NOT NULL,
     dismissed_at INTEGER,
     PRIMARY KEY (thread_id, pr_key)
   ) STRICT`,
  `CREATE INDEX thread_pull_requests_by_pr ON thread_pull_requests (pr_key)`,
  `CREATE TABLE scan_cursors (
     thread_id TEXT PRIMARY KEY,
     last_seq  INTEGER NOT NULL
   ) STRICT`,
  `ALTER TABLE pull_requests ADD COLUMN failing_checks INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE pull_requests ADD COLUMN running_checks INTEGER NOT NULL DEFAULT 0`,
];

interface LinkRow {
  thread_id: string;
  pr_key: string;
  source: string;
  role: string;
  decided_by: string;
  reason: string | null;
  linked_at: number;
  dismissed_at: number | null;
}

interface StatusRow {
  pr_key: string;
  url: string;
  title: string;
  author: string | null;
  head_ref: string | null;
  opened_at: number | null;
  state: string;
  checks: string;
  review: string;
  mergeable: string;
  failing_checks: number;
  running_checks: number;
  fetched_at: number;
  changed_at: number;
}

const toLink = (row: LinkRow): PullRequestLink => ({
  threadId: row.thread_id,
  prKey: row.pr_key,
  source: row.source as LinkSource,
  role: row.role as LinkRole,
  decidedBy: row.decided_by as DecidedBy,
  reason: row.reason,
  linkedAt: row.linked_at,
  dismissedAt: row.dismissed_at,
});

const toStatus = (row: StatusRow): PullRequestStatus => ({
  prKey: row.pr_key,
  url: row.url,
  title: row.title,
  author: row.author,
  headRef: row.head_ref,
  openedAt: row.opened_at,
  state: row.state as PrState,
  checks: row.checks as ChecksState,
  review: row.review as ReviewState,
  mergeable: row.mergeable as MergeableState,
  failingChecks: row.failing_checks,
  runningChecks: row.running_checks,
  fetchedAt: row.fetched_at,
  changedAt: row.changed_at,
});

function placeholders(n: number): string {
  return Array.from({ length: n }, () => "?").join(", ");
}

/** The plugin's data.db. better-sqlite3 is synchronous, so writes never interleave. */
export class SqliteRepository implements Repository {
  private constructor(private readonly db: Database) {}

  static open(bb: BbPluginApi): SqliteRepository {
    const db = bb.storage.database();
    bb.storage.migrate(db, MIGRATIONS);
    return new SqliteRepository(db);
  }

  linksOf(threadIds: readonly ThreadId[]): PullRequestLink[] {
    if (threadIds.length === 0) return [];
    return (
      this.db
        .prepare(
          `SELECT * FROM thread_pull_requests WHERE thread_id IN (${placeholders(threadIds.length)}) ORDER BY linked_at`,
        )
        .all(...threadIds) as LinkRow[]
    ).map(toLink);
  }

  linksOfPrs(prKeys: readonly PrKey[]): PullRequestLink[] {
    if (prKeys.length === 0) return [];
    return (
      this.db
        .prepare(
          `SELECT * FROM thread_pull_requests WHERE pr_key IN (${placeholders(prKeys.length)})`,
        )
        .all(...prKeys) as LinkRow[]
    ).map(toLink);
  }

  saveLink(link: PullRequestLink): void {
    this.db
      .prepare(
        `INSERT INTO thread_pull_requests
           (thread_id, pr_key, source, role, decided_by, reason, linked_at, dismissed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (thread_id, pr_key) DO UPDATE SET
           source = excluded.source, role = excluded.role, decided_by = excluded.decided_by,
           reason = excluded.reason, dismissed_at = excluded.dismissed_at`,
      )
      .run(
        link.threadId,
        link.prKey,
        link.source,
        link.role,
        link.decidedBy,
        link.reason,
        link.linkedAt,
        link.dismissedAt,
      );
  }

  deleteLink(threadId: ThreadId, prKey: PrKey): void {
    this.db
      .prepare(`DELETE FROM thread_pull_requests WHERE thread_id = ? AND pr_key = ?`)
      .run(threadId, prKey);
  }

  statuses(prKeys: readonly PrKey[]): Map<PrKey, PullRequestStatus> {
    if (prKeys.length === 0) return new Map();
    const rows = this.db
      .prepare(`SELECT * FROM pull_requests WHERE pr_key IN (${placeholders(prKeys.length)})`)
      .all(...prKeys) as StatusRow[];
    return new Map(rows.map((row) => [row.pr_key, toStatus(row)]));
  }

  saveStatus(s: PullRequestStatus): void {
    this.db
      .prepare(
        `INSERT INTO pull_requests
           (pr_key, url, title, author, head_ref, opened_at, state, checks, review, mergeable,
            failing_checks, running_checks, fetched_at, changed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (pr_key) DO UPDATE SET
           url = excluded.url, title = excluded.title, author = excluded.author,
           head_ref = excluded.head_ref, opened_at = excluded.opened_at, state = excluded.state,
           checks = excluded.checks, review = excluded.review, mergeable = excluded.mergeable,
           failing_checks = excluded.failing_checks, running_checks = excluded.running_checks,
           fetched_at = excluded.fetched_at, changed_at = excluded.changed_at`,
      )
      .run(
        s.prKey,
        s.url,
        s.title,
        s.author,
        s.headRef,
        s.openedAt,
        s.state,
        s.checks,
        s.review,
        s.mergeable,
        s.failingChecks,
        s.runningChecks,
        s.fetchedAt,
        s.changedAt,
      );
  }

  pollablePrKeys(): PrKey[] {
    return (
      this.db
        .prepare(
          `SELECT DISTINCT l.pr_key AS pr_key
             FROM thread_pull_requests l
             LEFT JOIN pull_requests p ON p.pr_key = l.pr_key
            WHERE l.dismissed_at IS NULL
              AND (p.pr_key IS NULL OR p.state IN ('open', 'draft'))`,
        )
        .all() as { pr_key: string }[]
    ).map((row) => row.pr_key);
  }

  scanCursor(threadId: ThreadId): number {
    const row = this.db
      .prepare(`SELECT last_seq FROM scan_cursors WHERE thread_id = ?`)
      .get(threadId) as { last_seq: number } | undefined;
    return row?.last_seq ?? 0;
  }

  saveScanCursor(threadId: ThreadId, seq: number): void {
    this.db
      .prepare(
        `INSERT INTO scan_cursors (thread_id, last_seq) VALUES (?, ?)
         ON CONFLICT (thread_id) DO UPDATE SET last_seq = excluded.last_seq`,
      )
      .run(threadId, seq);
  }
}
