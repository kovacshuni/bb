import { toast } from "sonner";
import {
  experimental_DetailRow as DetailRow,
  type ExperimentalThreadInfoProps,
} from "@get-bb/plugin-sdk/app";
import { Switch } from "@/components/ui/switch";
import { useAttentionById, useAttentionCommands } from "../readModel.js";

/** "Done for now" switch in the right sidebar's Info tab. */
export function DoneForNowInfoRow({ threadId }: ExperimentalThreadInfoProps) {
  const isDone = useAttentionById(threadId) === "done-for-now";
  const commands = useAttentionCommands();
  return (
    <DetailRow label="Done for now" icon={isDone ? "MailOpen" : "Mail"}>
      <span className="flex items-center gap-2">
        <Switch
          checked={isDone}
          aria-label="Done for now"
          onCheckedChange={(next) => {
            const done = next
              ? commands.markDoneForNow([threadId])
              : commands.markNeedsMe([threadId]);
            void done.catch(() => {
              toast.error(
                next
                  ? "Failed to mark done for now."
                  : "Failed to mark as needing you.",
              );
            });
          }}
        />
        <span className="text-muted-foreground">
          {isDone ? "Yes, grey icon" : "No, needs me"}
        </span>
      </span>
    </DetailRow>
  );
}
