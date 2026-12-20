import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { MarksChange } from "../domain/attention.js";
import type { DoneForNowMark, ThreadId } from "../domain/model.js";
import type {
  MarksPublisher,
  MarksRepository,
  ThreadTree,
} from "../domain/ports.js";
import { changeToDto, MARKS_CHANGED_CHANNEL } from "../domain/wire.js";

type Database = ReturnType<BbPluginApi["storage"]["database"]>;

/**
 * Append-only: bb records each statement by index and hash, so never edit
 * or reorder a shipped statement; add a new one instead.
 */
const MIGRATIONS = [
  `CREATE TABLE done_for_now (
     thread_id TEXT PRIMARY KEY,
     since     INTEGER NOT NULL
   ) STRICT`,
];

/** Marks in the plugin's own SQLite file, one row per done-for-now thread. */
export class SqliteMarksRepository implements MarksRepository {
  private constructor(private readonly db: Database) {}

  static open(bb: BbPluginApi): SqliteMarksRepository {
    const db = bb.storage.database();
    bb.storage.migrate(db, MIGRATIONS);
    return new SqliteMarksRepository(db);
  }

  all(): DoneForNowMark[] {
    const rows = this.db
      .prepare("SELECT thread_id, since FROM done_for_now")
      .all() as { thread_id: string; since: number }[];
    return rows.map((row) => ({ threadId: row.thread_id, since: row.since }));
  }

  save(change: MarksChange): void {
    const remove = this.db.prepare(
      "DELETE FROM done_for_now WHERE thread_id = ?",
    );
    const upsert = this.db.prepare(
      `INSERT INTO done_for_now (thread_id, since) VALUES (?, ?)
       ON CONFLICT (thread_id) DO UPDATE SET since = excluded.since`,
    );
    this.db.transaction(() => {
      for (const id of change.removed) remove.run(id);
      for (const mark of change.upserted) upsert.run(mark.threadId, mark.since);
    })();
  }
}

/** Asks bb's server for a thread's whole subtree, not only loaded rows. */
export class BbThreadTree implements ThreadTree {
  constructor(private readonly bb: BbPluginApi) {}

  async descendantsOf(threadId: ThreadId): Promise<ThreadId[]> {
    const result = await this.bb.sdk.threads.experimental_listDescendants({
      threadIds: [threadId],
    });
    return result.threads.find((row) => row.threadId === threadId)
      ?.descendantIds ?? [];
  }
}

export class RealtimeMarksPublisher implements MarksPublisher {
  constructor(private readonly bb: BbPluginApi) {}

  publish(change: MarksChange): void {
    this.bb.realtime.publish(MARKS_CHANGED_CHANNEL, changeToDto(change));
  }
}

/** Version 1 kept the whole set as one JSON value in bb's shared storage. */
const LEGACY_KV_KEY = "done-for-now:v1";

export async function migrateLegacyKv(
  bb: BbPluginApi,
  repository: MarksRepository,
): Promise<number> {
  const legacy = await bb.storage.kv.get<Record<string, unknown>>(
    LEGACY_KV_KEY,
  );
  if (legacy === undefined) return 0;
  const upserted: DoneForNowMark[] = [];
  for (const [threadId, iso] of Object.entries(legacy ?? {})) {
    const since = typeof iso === "string" ? Date.parse(iso) : Number.NaN;
    if (threadId.length > 0 && Number.isFinite(since)) {
      upserted.push({ threadId, since });
    }
  }
  repository.save({ upserted, removed: [] });
  await bb.storage.kv.delete(LEGACY_KV_KEY);
  return upserted.length;
}
