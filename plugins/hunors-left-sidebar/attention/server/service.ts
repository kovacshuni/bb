import {
  decide,
  isEmptyChange,
  type AttentionCommand,
  type MarksChange,
} from "../domain/attention.js";
import type { DoneForNowMark, Instant, ThreadId } from "../domain/model.js";
import type {
  MarksPublisher,
  MarksRepository,
  ThreadTree,
} from "../domain/ports.js";

/** The application service: every way in (RPC, CLI) goes through here. */
export class AttentionService {
  constructor(
    private readonly repository: MarksRepository,
    private readonly tree: ThreadTree,
    private readonly publisher: MarksPublisher,
    private readonly now: () => Instant = Date.now,
  ) {}

  marks(): DoneForNowMark[] {
    return this.repository.all();
  }

  markDoneForNow(threadIds: readonly ThreadId[]): MarksChange {
    return this.handle({
      type: "mark-done-for-now",
      threadIds,
      at: this.now(),
    });
  }

  markNeedsMe(threadIds: readonly ThreadId[]): MarksChange {
    return this.handle({ type: "mark-needs-me", threadIds });
  }

  async markSubThreadsDoneForNow(parentId: ThreadId): Promise<MarksChange> {
    return this.markDoneForNow(await this.tree.descendantsOf(parentId));
  }

  async markSubThreadsNeedsMe(parentId: ThreadId): Promise<MarksChange> {
    return this.markNeedsMe(await this.tree.descendantsOf(parentId));
  }

  private handle(command: AttentionCommand): MarksChange {
    if (command.threadIds.length === 0) return { upserted: [], removed: [] };
    // better-sqlite3 is synchronous, so read-decide-save cannot interleave.
    const current = new Map(
      this.repository.all().map((mark) => [mark.threadId, mark] as const),
    );
    const change = decide(command, current);
    if (isEmptyChange(change)) return change;
    this.repository.save(change);
    this.publisher.publish(change);
    return change;
  }
}
