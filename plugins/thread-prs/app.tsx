import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  definePluginApp,
  experimental_THREAD_ACTION_GROUPS,
  type PluginThreadActionRegistration,
  experimental_Icon as Icon,
  experimental_InfoSection as InfoSection,
  experimental_THREAD_INFO_SECTION_GROUPS,
  experimental_useRpcKeyedQuery,
  useRpc,
  type ExperimentalThreadInfoProps,
} from "@get-bb/plugin-sdk/app";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { threadPrsRpcContract } from "./server/contract.js";
import type { ThreadView } from "./server/service.js";

type Pr = ThreadView["pullRequests"][number];

const SHOWN = 5;

/** GitHub's PR icon and state color: the only color in the section. */
function stateIcon(pr: Pr): { name: "GitPullRequest" | "GitPullRequestDraft" | "GitMerge" | "GitPullRequestClosed"; className: string } {
  switch (pr.state) {
    case "merged":
      return { name: "GitMerge", className: "text-purple-600 dark:text-purple-400" };
    case "closed":
      return { name: "GitPullRequestClosed", className: "text-muted-foreground" };
    case "draft":
      return { name: "GitPullRequestDraft", className: "text-muted-foreground" };
    default:
      return { name: "GitPullRequest", className: "text-green-600 dark:text-green-500" };
  }
}

/** A few words on where it stands; `strong` when it waits on me. */
function statusText(pr: Pr): { text: string; strong: boolean } | null {
  if (pr.state === null) return { text: "loading", strong: false };
  if (pr.state === "merged" || pr.state === "closed") return null;
  if (pr.state === "draft") return { text: "draft", strong: true };
  if (pr.failingChecks > 0 || pr.checks === "failing") {
    return { text: `${pr.failingChecks || ""} failing`.trim(), strong: true };
  }
  if (pr.review === "changes_requested") return { text: "changes requested", strong: true };
  if (pr.mergeable === "conflicts") return { text: "conflicts", strong: true };
  if (pr.standing === "needs-me") return { text: "ready to merge", strong: true };
  if (pr.runningChecks > 0 || pr.checks === "pending") {
    return { text: `${pr.runningChecks || ""} running`.trim(), strong: false };
  }
  if (pr.review === "required") return { text: "in review", strong: false };
  return null;
}

function PrRow({ pr, threadId }: { pr: Pr; threadId: string }) {
  const rpc = useRpc<typeof threadPrsRpcContract>();
  const icon = stateIcon(pr);
  const status = statusText(pr);
  const fail = (what: string) => () => toast.error(`Could not ${what}.`);
  return (
    <li className="group/pr relative grid list-none grid-cols-[16px_1fr_auto] gap-x-2.5 rounded-md px-1 py-1.5 hover:bg-muted/50">
      <Icon name={icon.name} className={`mt-0.5 size-4 ${icon.className}`} />
      <a
        href={pr.url}
        target="_blank"
        rel="noreferrer"
        title={pr.title}
        className="min-w-0 truncate text-[13px] leading-5 text-foreground hover:underline"
      >
        {pr.title || `${pr.repo}#${pr.number}`}
      </a>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Pull request actions"
            className="row-span-1 grid size-5 place-items-center rounded text-muted-foreground opacity-0 hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover/pr:opacity-100 data-[state=open]:opacity-100"
          >
            <Icon name="MoreHorizontal" className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => window.open(pr.url, "_blank", "noreferrer")}>
            Open on GitHub
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => void navigator.clipboard.writeText(pr.url).catch(fail("copy the link"))}
          >
            Copy link
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() =>
              void rpc
                .call("setRole", {
                  threadId,
                  prKey: pr.prKey,
                  role: pr.role === "mentioned" ? "ours" : "mentioned",
                })
                .catch(fail("change it"))
            }
          >
            {pr.role === "mentioned" ? "Belongs to this thread" : "Only mentioned here"}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              void rpc.call("unlink", { threadId, prKey: pr.prKey }).catch(fail("remove it"))
            }
          >
            Remove from this thread
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="col-start-2 truncate text-xs text-muted-foreground" title={pr.reason ?? undefined}>
        {pr.repo.split("/")[1]} #{pr.number}
      </span>
      {status && (
        <span
          className={`col-start-3 justify-self-end whitespace-nowrap text-xs ${status.strong ? "text-foreground" : "text-muted-foreground"}`}
        >
          {status.text}
        </span>
      )}
    </li>
  );
}

function LinkField({ threadId, onDone }: { threadId: string; onDone: () => void }) {
  const rpc = useRpc<typeof threadPrsRpcContract>();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!value.trim()) return;
    setBusy(true);
    try {
      await rpc.call("link", { threadId, reference: value.trim() });
      setValue("");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not link it.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="mb-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <input
        autoFocus
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && onDone()}
        placeholder="Paste a PR link or owner/repo#12, then Enter"
        className="w-full rounded-md border border-border bg-transparent px-2 py-1 text-xs outline-none focus:border-foreground/30"
        disabled={busy}
      />
    </form>
  );
}

function HeaderButton(props: { label: string; icon: "Plus" | "RotateCcw"; onClick: () => void; busy?: boolean }) {
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      disabled={props.busy}
      onClick={props.onClick}
      className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
    >
      <Icon name={props.icon} className={`size-3.5 ${props.busy ? "animate-spin" : ""}`} />
    </button>
  );
}

function PullRequestsSection({ threadId }: ExperimentalThreadInfoProps) {
  const { data } = experimental_useRpcKeyedQuery({
    contract: threadPrsRpcContract,
    method: "pullRequests",
    keys: [threadId],
  });
  const rpc = useRpc<typeof threadPrsRpcContract>();
  const [linking, setLinking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [showMentioned, setShowMentioned] = useState(false);
  const prs = data?.[threadId]?.pullRequests ?? [];
  const own = prs.filter((pr) => pr.role !== "mentioned");
  const mentioned = prs.filter((pr) => pr.role === "mentioned");
  // No pull requests, no section: the thread menu finds or links the first one.
  if (prs.length === 0) return null;

  const refresh = async () => {
    setRefreshing(true);
    try {
      await rpc.call("refresh", { threadId });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not refresh.");
    } finally {
      setRefreshing(false);
    }
  };

  const shown = showAll ? own : own.slice(0, SHOWN);
  return (
    <InfoSection
      label="Pull requests"
      trailing={
        <span className="flex items-center gap-0.5">
          <HeaderButton label="Link a pull request" icon="Plus" onClick={() => setLinking((v) => !v)} />
          <HeaderButton label="Refresh" icon="RotateCcw" busy={refreshing} onClick={() => void refresh()} />
        </span>
      }
    >
      {linking && <LinkField threadId={threadId} onDone={() => setLinking(false)} />}
      {own.length > 0 && (
        <ul className="m-0 p-0">
          {shown.map((pr) => (
            <PrRow key={pr.prKey} pr={pr} threadId={threadId} />
          ))}
        </ul>
      )}
      {own.length > SHOWN && (
        <button
          type="button"
          className="mt-0.5 px-1 text-xs text-muted-foreground hover:text-foreground"
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll ? "Show less" : "Show more"}
        </button>
      )}
      {mentioned.length > 0 && (
        <div className="mt-2 border-t border-border/60 pt-1.5">
          <button
            type="button"
            className="flex items-center gap-1 px-1 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => setShowMentioned((v) => !v)}
          >
            <Icon name="ChevronRight" className={`size-3 transition-transform ${showMentioned ? "rotate-90" : ""}`} />
            Mentioned in this thread ({mentioned.length})
          </button>
          {showMentioned && (
            <ul className="m-0 mt-1 p-0 opacity-80">
              {mentioned.map((pr) => (
                <PrRow key={pr.prKey} pr={pr} threadId={threadId} />
              ))}
            </ul>
          )}
        </div>
      )}
    </InfoSection>
  );
}

/** "Pull requests ▸" in every thread menu: how a thread gets its first one. */
function useMenuData() {
  const rpc = useRpc<typeof threadPrsRpcContract>();
  return useMemo(() => {
    const ownCount = async (threadId: string) => {
      const view = await rpc.call("pullRequests", { keys: [threadId] });
      return view[threadId]?.pullRequests.filter((pr) => pr.role !== "mentioned").length ?? 0;
    };
    return {
      find: async (threadId: string) => {
        const id = toast.loading("Looking for pull requests…");
        try {
          await rpc.call("refresh", { threadId });
          const own = await ownCount(threadId);
          toast.success(
            own === 0
              ? "No pull requests of this thread found."
              : `${own} pull request${own === 1 ? "" : "s"} of this thread.`,
            { id },
          );
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Could not look for pull requests.", { id });
        }
      },
      linkFromClipboard: async (threadId: string) => {
        try {
          const text = (await navigator.clipboard.readText()).trim();
          if (!text) {
            toast.error("The clipboard is empty: copy a pull request link first.");
            return;
          }
          const { prKey } = await rpc.call("link", { threadId, reference: text });
          toast.success(`Linked ${prKey.replace(/^github\.com\//, "")}.`);
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Could not link it.");
        }
      },
    };
  }, [rpc]);
}

const pullRequestsAction: PluginThreadActionRegistration<ReturnType<typeof useMenuData>> = {
  id: "pull-requests",
  title: "Pull requests",
  icon: "GitPullRequest",
  group: experimental_THREAD_ACTION_GROUPS.state,
  order: 60,
  useData: useMenuData,
  item: ({ thread, data }) => ({
    label: "Pull requests",
    icon: "GitPullRequest",
    choices: {
      items: [
        { id: "find", label: "Find in this thread" },
        { id: "clipboard", label: "Link from clipboard" },
      ],
    },
    run: ({ value }) => {
      if (value === "clipboard") void data.linkFromClipboard(thread.id);
      else void data.find(thread.id);
    },
  }),
};

export default definePluginApp((app) => {
  // Both places show the section only for threads that have pull requests.
  // The side panel's Info tab, also for panes too narrow for the card.
  app.slots.experimental_threadInfoSection({
    id: "pull-requests",
    group: experimental_THREAD_INFO_SECTION_GROUPS.related,
    order: 10,
    component: PullRequestsSection,
  });
  // The thread context card at the conversation's upper right.
  app.slots.experimental_threadContextItem({
    id: "pull-requests",
    title: "Pull requests",
    group: experimental_THREAD_INFO_SECTION_GROUPS.related,
    order: 10,
    card: { section: PullRequestsSection },
  });
  app.slots.experimental_threadAction(pullRequestsAction);
});
