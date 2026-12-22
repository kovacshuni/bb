import { useMemo } from "react";
import { toast } from "sonner";
import {
  experimental_THREAD_ACTION_GROUPS,
  experimental_useSidebarThreads,
  type PluginThreadActionRegistration,
} from "@get-bb/plugin-sdk/app";
import type { Attention, ThreadId } from "../../domain/model.js";
import {
  useAttentionCommands,
  useAttentionLookup,
  type AttentionCommands,
} from "../readModel.js";

interface ActionData {
  attentionOf: (threadId: ThreadId) => Attention;
  commands: AttentionCommands;
  /** Sub-threads the sidebar has loaded; the server resolves the full set. */
  loadedSubThreadsOf: (threadId: ThreadId) => readonly ThreadId[];
}

function useActionData(): ActionData {
  const attentionOf = useAttentionLookup();
  const commands = useAttentionCommands();
  const { threads } = experimental_useSidebarThreads();
  const loadedSubThreadsOf = useMemo(() => {
    const children = new Map<ThreadId, ThreadId[]>();
    for (const thread of threads) {
      if (thread.parentThreadId === null || thread.isArchived) continue;
      const list = children.get(thread.parentThreadId);
      if (list) list.push(thread.id);
      else children.set(thread.parentThreadId, [thread.id]);
    }
    return (threadId: ThreadId) => {
      const out: ThreadId[] = [];
      const stack = [...(children.get(threadId) ?? [])];
      while (stack.length > 0) {
        const id = stack.pop()!;
        out.push(id);
        stack.push(...(children.get(id) ?? []));
      }
      return out;
    };
  }, [threads]);
  return useMemo(
    () => ({ attentionOf, commands, loadedSubThreadsOf }),
    [attentionOf, commands, loadedSubThreadsOf],
  );
}

function report(promise: Promise<void>, failure: string): void {
  void promise.catch(() => toast.error(failure));
}

export const doneForNowAction: PluginThreadActionRegistration<ActionData> = {
  id: "done-for-now",
  title: "Done for now / Needs me again",
  icon: "MailOpen",
  group: experimental_THREAD_ACTION_GROUPS.state,
  order: 40,
  useData: useActionData,
  item: ({ thread, data }) => {
    const isDone = data.attentionOf(thread.id) === "done-for-now";
    return {
      label: isDone ? "Needs me again" : "Done for now",
      detail: isDone
        ? "Colored icon: waiting for you"
        : "Grey icon until something new happens",
      icon: isDone ? "Mail" : "MailOpen",
      run: () =>
        isDone
          ? report(
              data.commands.markNeedsMe([thread.id]),
              "Failed to mark as needing you.",
            )
          : report(
              data.commands.markDoneForNow([thread.id]),
              "Failed to mark done for now.",
            ),
    };
  },
  experimental_bulkItem: ({ threads, data }) => {
    const ids = threads.map((thread) => thread.id);
    const allDone = ids.every((id) => data.attentionOf(id) === "done-for-now");
    return {
      label: allDone ? "Needs me again" : "Done for now",
      icon: allDone ? "Mail" : "MailOpen",
      run: () =>
        allDone
          ? report(
              data.commands.markNeedsMe(ids),
              "Failed to mark as needing you.",
            )
          : report(
              data.commands.markDoneForNow(ids),
              "Failed to mark done for now.",
            ),
    };
  },
};

export const subThreadsDoneForNowAction: PluginThreadActionRegistration<ActionData> =
  {
    id: "sub-threads-done-for-now",
    title: "All sub-threads done for now",
    icon: "MailOpen",
    group: experimental_THREAD_ACTION_GROUPS.state,
    order: 41,
    useData: useActionData,
    item: ({ thread, data }) => {
      const ids = data.loadedSubThreadsOf(thread.id);
      if (ids.length === 0) return null;
      const allDone = ids.every(
        (id) => data.attentionOf(id) === "done-for-now",
      );
      return {
        label: allDone
          ? "All sub-threads need me again"
          : "All sub-threads done for now",
        detail: `${ids.length} sub-thread${ids.length === 1 ? "" : "s"}`,
        icon: allDone ? "Mail" : "MailOpen",
        run: () =>
          allDone
            ? report(
                data.commands.markSubThreadsNeedsMe(thread.id),
                "Failed to mark sub-threads as needing you.",
              )
            : report(
                data.commands.markSubThreadsDoneForNow(thread.id),
                "Failed to mark sub-threads done for now.",
              ),
      };
    },
  };
