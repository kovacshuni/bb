import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { threadListRpcContract } from "../../server.js";
import {
  DONE_FOR_NOW_CHANGED_CHANNEL,
  doneForNowChangedSignalSchema,
  doneForNowMapSchema,
  type DoneForNowMap,
} from "../../shared/done-for-now.js";

// One done-for-now set per window, shared by the list, menus and Info tab.
let doneForNow: DoneForNowMap = {};
let loadStarted = false;
const listeners = new Set<() => void>();

function publish(next: DoneForNowMap) {
  doneForNow = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): DoneForNowMap {
  return doneForNow;
}

type ThreadListRpc = ReturnType<typeof useRpc<typeof threadListRpcContract>>;

function parseMap(result: unknown): DoneForNowMap | null {
  const parsed = doneForNowMapSchema.safeParse(
    (result as { doneForNow?: unknown } | null)?.doneForNow,
  );
  return parsed.success ? parsed.data : null;
}

/**
 * Loads the done-for-now set once per window and follows the server's
 * realtime signal. Every caller gets the same set and re-renders on change.
 */
export function useDoneForNowMap(): DoneForNowMap {
  const rpc = useRpc<typeof threadListRpcContract>();
  useEffect(() => {
    if (loadStarted) return;
    loadStarted = true;
    void rpc
      .call("listDoneForNow", null)
      .then((result) => {
        const map = parseMap(result);
        if (map) publish(map);
      })
      .catch((error: unknown) => {
        loadStarted = false;
        console.warn(
          `hunors-left-sidebar: loading done-for-now threads failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
  }, [rpc]);
  useRealtime(DONE_FOR_NOW_CHANGED_CHANNEL, (payload: unknown) => {
    const parsed = doneForNowChangedSignalSchema.safeParse(payload);
    if (parsed.success) publish(parsed.data.doneForNow);
  });
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function useIsDoneForNow(threadId: string): boolean {
  return useDoneForNowMap()[threadId] !== undefined;
}

/** Optimistic local update, then the server's answer replaces it. */
async function setDoneForNow(
  rpc: ThreadListRpc,
  threadIds: readonly string[],
  value: boolean,
): Promise<void> {
  if (threadIds.length === 0) return;
  const previous = doneForNow;
  const next = { ...doneForNow };
  const now = new Date().toISOString();
  for (const id of threadIds) {
    if (value) next[id] ??= now;
    else delete next[id];
  }
  publish(next);
  try {
    const result = await rpc.call("setDoneForNow", {
      threadIds: [...threadIds],
      doneForNow: value,
    });
    const map = parseMap(result);
    if (map) publish(map);
  } catch (error) {
    publish(previous);
    throw error;
  }
}

export function useSetDoneForNow() {
  const rpc = useRpc<typeof threadListRpcContract>();
  return useCallback(
    (threadIds: readonly string[], value: boolean) =>
      setDoneForNow(rpc, threadIds, value),
    [rpc],
  );
}
