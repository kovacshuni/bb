import {
  experimental_useSidebarThreads,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import type { Attention, ThreadId } from "../../domain/model.js";
import { useAttentionLookup } from "../readModel.js";

const RECENTS = "[data-root-compose-mobile-recents] li";
/** The box bb draws around the provider icon. */
const TILE = "span.size-7.border";

/**
 * Styles for the "Recent" list on the phone's home screen. bb draws that
 * list itself and offers no slot for it, so it is reached by its markup: if
 * bb changes that markup, these rules match nothing and bb's look returns.
 */
export function homeRecentsCss(
  threads: readonly Pick<PluginSidebarThread, "id" | "href">[],
  attentionFor: (threadId: ThreadId) => Attention,
): string {
  // Full opacity too: bb fades every sub-thread, which would read as done.
  const plain = `${RECENTS} ${TILE}{border-color:transparent;background:none;opacity:1}`;
  const done = threads
    .filter((thread) => attentionFor(thread.id) === "done-for-now")
    .map((thread) => `a[href=${JSON.stringify(thread.href)}]`);
  if (done.length === 0) return plain;
  return `${plain}\n${RECENTS}:has(${done.join(",")}) ${TILE}{opacity:.4;filter:grayscale(1)}`;
}

/** Mounted with the sidebar list, which bb keeps mounted behind the home screen. */
export function HomeRecentsStyle() {
  const { threads } = experimental_useSidebarThreads();
  const attentionFor = useAttentionLookup();
  return <style>{homeRecentsCss(threads, attentionFor)}</style>;
}
