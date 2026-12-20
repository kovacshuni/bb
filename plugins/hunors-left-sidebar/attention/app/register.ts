import {
  experimental_THREAD_INFO_ROW_GROUPS,
  type PluginAppBuilder,
} from "@get-bb/plugin-sdk/app";
import { doneForNowAction, subThreadsDoneForNowAction } from "./ui/actions.js";
import { DoneForNowInfoRow } from "./ui/InfoRow.js";

/** Everything attention adds to bb's UI besides the row icon. */
export function registerAttention(app: PluginAppBuilder): void {
  app.slots.experimental_threadAction(doneForNowAction);
  app.slots.experimental_threadAction(subThreadsDoneForNowAction);
  app.slots.experimental_threadInfoRow({
    id: "done-for-now",
    group: experimental_THREAD_INFO_ROW_GROUPS.thread,
    order: 90,
    component: DoneForNowInfoRow,
  });
}
