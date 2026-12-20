import { useMemo } from "react";
import { toast } from "sonner";
import {
  experimental_THREAD_ACTION_GROUPS,
  experimental_useSidebarThreads,
  type PluginThreadActionRegistration,
} from "@get-bb/plugin-sdk/app";
import type { DoneForNowMap } from "../../shared/done-for-now.js";
import { useDoneForNowMap, useSetDoneForNow } from "./doneForNowStore.js";

interface DoneForNowData {
  doneForNow: DoneForNowMap;
  setDoneForNow: (threadIds: readonly string[], value: boolean) => Promise<void>;
  /** Every live descendant of a thread, by the sidebar's parent links. */
  descendantsOf: (threadId: string) => readonly string[];
}

function useDoneForNowData(): DoneForNowData {
  const doneForNow = useDoneForNowMap();
  const setDoneForNow = useSetDoneForNow();
  const { threads } = experimental_useSidebarThreads();
  const childrenByParent = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const thread of threads) {
      if (thread.parentThreadId === null || thread.isArchived) continue;
      const siblings = map.get(thread.parentThreadId);
      if (siblings) siblings.push(thread.id);
      else map.set(thread.parentThreadId, [thread.id]);
    }
    return map;
  }, [threads]);
  const descendantsOf = useMemo(
    () => (threadId: string) => {
      const out: string[] = [];
      const seen = new Set<string>([threadId]);
      const stack = [...(childrenByParent.get(threadId) ?? [])];
      while (stack.length > 0) {
        const id = stack.pop()!;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push(id);
        stack.push(...(childrenByParent.get(id) ?? []));
      }
      return out;
    },
    [childrenByParent],
  );
  return useMemo(
    () => ({ doneForNow, setDoneForNow, descendantsOf }),
    [doneForNow, setDoneForNow, descendantsOf],
  );
}

function runSet(
  data: DoneForNowData,
  threadIds: readonly string[],
  value: boolean,
): void {
  void data.setDoneForNow(threadIds, value).catch(() => {
    toast.error(
      value ? "Failed to mark done for now." : "Failed to mark as needing you.",
    );
  });
}

export const doneForNowAction: PluginThreadActionRegistration<DoneForNowData> =
  {
    id: "done-for-now",
    title: "Done for now / Needs me again",
    icon: "Pause",
    group: experimental_THREAD_ACTION_GROUPS.state,
    order: 40,
    useData: useDoneForNowData,
    item: ({ thread, data }) => {
      const isDone = data.doneForNow[thread.id] !== undefined;
      return {
        label: isDone ? "Needs me again" : "Done for now",
        detail: isDone
          ? "Colored icon: waiting for you"
          : "Grey icon: not waiting for you",
        icon: isDone ? "Play" : "Pause",
        run: () => runSet(data, [thread.id], !isDone),
      };
    },
    experimental_bulkItem: ({ threads, data }) => {
      const ids = threads.map((thread) => thread.id);
      const allDone = ids.every((id) => data.doneForNow[id] !== undefined);
      return {
        label: allDone ? "Needs me again" : "Done for now",
        icon: allDone ? "Play" : "Pause",
        run: () => runSet(data, ids, !allDone),
      };
    },
  };

export const subThreadsDoneForNowAction: PluginThreadActionRegistration<DoneForNowData> =
  {
    id: "sub-threads-done-for-now",
    title: "All sub-threads done for now",
    icon: "Pause",
    group: experimental_THREAD_ACTION_GROUPS.state,
    order: 41,
    useData: useDoneForNowData,
    item: ({ thread, data }) => {
      const ids = data.descendantsOf(thread.id);
      if (ids.length === 0) return null;
      const allDone = ids.every((id) => data.doneForNow[id] !== undefined);
      return {
        label: allDone
          ? "All sub-threads need me again"
          : "All sub-threads done for now",
        detail: `${ids.length} sub-thread${ids.length === 1 ? "" : "s"}`,
        icon: allDone ? "Play" : "Pause",
        run: () => runSet(data, ids, !allDone),
      };
    },
  };
