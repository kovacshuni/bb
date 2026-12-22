import {
  definePluginApp,
  type PluginThreadListProps,
} from "@get-bb/plugin-sdk/app";
import { CompactViewportOverrideProvider } from "@/components/ui/hooks/use-compact-viewport";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PreferencesSync } from "./app/preferences/PreferencesSync.js";
import { ProjectList } from "./app/list/ProjectList.js";
import { useSidebarThreadReveal } from "./app/list/useSidebarThreadReveal.js";
import { registerAttention } from "./attention/app/register.js"; // hunors-left-sidebar
import { HomeRecentsStyle } from "./attention/app/ui/HomeRecentsStyle.js"; // hunors-left-sidebar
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
          {isCompactViewport ? <HomeRecentsStyle /> : null /* hunors-left-sidebar */}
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
  // hunors-left-sidebar: own id and title; "Move to section" stays with bb's
  // bundled Thread list, which keeps registering it.
  app.slots.experimental_threadList({
    id: "hunors-left-sidebar",
    title: "Hunor's left sidebar",
    description:
      "bb's thread list; threads done for now show a grey provider icon.",
    component: ThreadList,
  });
  registerAttention(app);
});
