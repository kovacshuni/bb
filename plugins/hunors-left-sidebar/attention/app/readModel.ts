import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import {
  experimental_useSidebarThreads,
  useRealtime,
  useRealtimeConnectionState,
  useRpc,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import {
  applyChange,
  attentionOf,
  decide,
  type AttentionCommand,
  type MarksChange,
} from "../domain/attention.js";
import type {
  Attention,
  DoneForNowMark,
  MarksById,
  ThreadActivity,
  ThreadId,
} from "../domain/model.js";
import {
  changeFromDto,
  marksChangeDtoSchema,
  markDtoSchema,
  marksFromDto,
  MARKS_CHANGED_CHANNEL,
} from "../domain/wire.js";
import type { attentionRpcContract } from "../server/entrypoints.js";

/**
 * The window's copy of the marks: loaded once, then kept current from the
 * server's change messages. Reloaded after a realtime reconnect, since
 * changes sent while disconnected are lost.
 */
let marks: MarksById = new Map();
let loading: Promise<void> | null = null;
/** True until loaded on the current connection; reset by a disconnect. */
let needsLoad = true;
const listeners = new Set<() => void>();

function setMarks(next: MarksById) {
  marks = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getMarks = () => marks;

type AttentionRpc = ReturnType<typeof useRpc<typeof attentionRpcContract>>;

function load(rpc: AttentionRpc): Promise<void> {
  loading ??= rpc
    .call("listDoneForNowMarks", null)
    .then((result) => {
      const parsed = markDtoSchema
        .array()
        .safeParse((result as { marks?: unknown }).marks);
      if (parsed.success) {
        setMarks(
          new Map(marksFromDto(parsed.data).map((m) => [m.threadId, m])),
        );
      }
    })
    .catch((error: unknown) => {
      needsLoad = true;
      console.warn(
        `hunors-left-sidebar: loading done-for-now marks failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/**
 * Every component reading marks calls this. Loading is shared and happens
 * once per connection; applying a change message is idempotent, so it does
 * not matter how many mounted readers receive it.
 */
function useMarksSync(): void {
  const rpc = useRpc<typeof attentionRpcContract>();
  const connection = useRealtimeConnectionState();
  useEffect(() => {
    if (connection !== "connected") {
      needsLoad = true;
      return;
    }
    if (!needsLoad) return;
    needsLoad = false;
    void load(rpc);
  }, [connection, rpc]);
  useRealtime(MARKS_CHANGED_CHANNEL, (payload: unknown) => {
    const parsed = marksChangeDtoSchema.safeParse(payload);
    if (parsed.success) {
      setMarks(applyChange(marks, changeFromDto(parsed.data)));
    }
  });
}

export function useMarks(): MarksById {
  useMarksSync();
  return useSyncExternalStore(subscribe, getMarks, getMarks);
}

export function activityOf(thread: PluginSidebarThread): ThreadActivity {
  return {
    status: thread.status,
    hasPendingInteraction: thread.hasPendingInteraction,
    latestAttentionAt: thread.latestAttentionAt,
  };
}

/** The domain rule applied to a sidebar row. */
export function useAttention(thread: PluginSidebarThread): Attention {
  const current = useMarks();
  return attentionOf(current.get(thread.id), activityOf(thread));
}

/** For surfaces that only know the id, such as the Info tab. */
export function useAttentionById(threadId: ThreadId): Attention {
  const current = useMarks();
  const { threads } = experimental_useSidebarThreads();
  const thread = threads.find((candidate) => candidate.id === threadId);
  if (thread === undefined) {
    return current.has(threadId) ? "done-for-now" : "needs-me";
  }
  return attentionOf(current.get(threadId), activityOf(thread));
}

/** Every attention of the given threads, for menus over many rows. */
export function useAttentionLookup(): (threadId: ThreadId) => Attention {
  const current = useMarks();
  const { threads } = experimental_useSidebarThreads();
  return useMemo(() => {
    const byId = new Map(threads.map((t) => [t.id, t] as const));
    return (threadId: ThreadId) => {
      const thread = byId.get(threadId);
      const mark: DoneForNowMark | undefined = current.get(threadId);
      if (thread === undefined) return mark ? "done-for-now" : "needs-me";
      return attentionOf(mark, activityOf(thread));
    };
  }, [current, threads]);
}

export interface AttentionCommands {
  markDoneForNow(threadIds: readonly ThreadId[]): Promise<void>;
  markNeedsMe(threadIds: readonly ThreadId[]): Promise<void>;
  markSubThreadsDoneForNow(threadId: ThreadId): Promise<void>;
  markSubThreadsNeedsMe(threadId: ThreadId): Promise<void>;
}

/**
 * Commands go to the server; plain marks update this window at once through
 * the same `decide` the server runs, and the server's answer settles it.
 */
export function useAttentionCommands(): AttentionCommands {
  const rpc = useRpc<typeof attentionRpcContract>();

  const settle = useCallback((result: unknown) => {
    const parsed = marksChangeDtoSchema.safeParse(result);
    if (parsed.success) setMarks(applyChange(marks, changeFromDto(parsed.data)));
  }, []);

  const optimistic = useCallback(
    async (command: AttentionCommand, send: () => Promise<unknown>) => {
      const before = marks;
      const change: MarksChange = decide(command, marks);
      setMarks(applyChange(marks, change));
      try {
        settle(await send());
      } catch (error) {
        setMarks(before);
        throw error;
      }
    },
    [settle],
  );

  return useMemo(
    () => ({
      markDoneForNow: (threadIds) =>
        optimistic(
          { type: "mark-done-for-now", threadIds, at: Date.now() },
          () => rpc.call("markDoneForNow", { threadIds: [...threadIds] }),
        ),
      markNeedsMe: (threadIds) =>
        optimistic({ type: "mark-needs-me", threadIds }, () =>
          rpc.call("markNeedsMe", { threadIds: [...threadIds] }),
        ),
      markSubThreadsDoneForNow: async (threadId) =>
        settle(await rpc.call("markSubThreadsDoneForNow", { threadId })),
      markSubThreadsNeedsMe: async (threadId) =>
        settle(await rpc.call("markSubThreadsNeedsMe", { threadId })),
    }),
    [optimistic, rpc, settle],
  );
}
