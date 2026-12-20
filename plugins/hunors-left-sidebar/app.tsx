import {
  definePluginApp,
  experimental_THREAD_INFO_ROW_GROUPS,
  type PluginThreadListProps,
} from "@get-bb/plugin-sdk/app";
import { CompactViewportOverrideProvider } from "@/components/ui/hooks/use-compact-viewport";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PreferencesSync } from "./app/preferences/PreferencesSync.js";
import { ProjectList } from "./app/list/ProjectList.js";
import { useSidebarThreadReveal } from "./app/list/useSidebarThreadReveal.js";
import {
  doneForNowAction,
  subThreadsDoneForNowAction,
} from "./app/done-for-now/doneForNowActions.js";
import { DoneForNowInfoRow } from "./app/done-for-now/DoneForNowInfoRow.js";
import { ThreadSelectionProvider } from "./app/selection/threadSelection.js";
import { SidebarScrollAreaProvider } from "./app/ui/sidebar.js";

function ThreadList({
  activeThreadId,
  isCompactViewport,
  onNavigate,
  experimental_scrollElement,
}: PluginThreadListProps) {
  return (
    <CompactViewportOverrideProvider isCompactViewport={isCompactViewport}>
      <SidebarScrollAreaProvider scrollElement={experimental_scrollElement}>
        <TooltipProvider>
          <PreferencesSync />
          <ThreadListReveal />
          <ThreadSelectionProvider activeThreadId={activeThreadId}>
            <ProjectList
              activeThreadId={activeThreadId}
              onProjectSelect={onNavigate}
            />
          </ThreadSelectionProvider>
        </TooltipProvider>
      </SidebarScrollAreaProvider>
    </CompactViewportOverrideProvider>
  );
}

function ThreadListReveal() {
  useSidebarThreadReveal();
  return null;
}

export default definePluginApp((app) => {
  app.slots.experimental_threadList({
    id: "hunors-left-sidebar",
    title: "Hunor's left sidebar",
    description:
      "bb's thread list, where threads done for now show a grey provider icon.",
    component: ThreadList,
  });
  // bb's bundled Thread list keeps registering "Move to section"; registering
  // it here too would show it twice in every thread menu.
  app.slots.experimental_threadAction(doneForNowAction);
  app.slots.experimental_threadAction(subThreadsDoneForNowAction);
  app.slots.experimental_threadInfoRow({
    id: "done-for-now",
    group: experimental_THREAD_INFO_ROW_GROUPS.thread,
    order: 90,
    component: DoneForNowInfoRow,
  });
});
