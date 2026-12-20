import { useState } from "react";
import { toast } from "sonner";
import {
  definePluginApp,
  experimental_InfoSection as InfoSection,
  experimental_THREAD_INFO_SECTION_GROUPS,
  experimental_useRpcKeyedQuery,
  useRpc,
  type ExperimentalThreadContextCardProps,
  type ExperimentalThreadInfoProps,
} from "@get-bb/plugin-sdk/app";
import { threadPrsRpcContract } from "./server/contract.js";
import type { ThreadView } from "./server/service.js";

type Pr = ThreadView["pullRequests"][number];

const DOT: Record<NonNullable<Pr["standing"]>, string> = {
  "needs-me": "bg-red-500",
  "waiting-on-others": "bg-yellow-500",
  done: "bg-muted-foreground/50",
};

function whereItStands(pr: Pr): string {
  if (pr.state === null) return "not fetched yet";
  if (pr.state === "merged") return "merged";
  if (pr.state === "closed") return "closed";
  if (pr.state === "draft") return "draft";
  if (pr.checks === "failing") return "checks failing";
  if (pr.review === "changes_requested") return "changes requested";
  if (pr.mergeable === "conflicts") return "conflicts";
  if (pr.standing === "needs-me") return "ready to merge";
  if (pr.checks === "pending") return "checks running";
  if (pr.review === "required") return "review requested";
  return "open";
}

function PrRow({ pr, threadId }: { pr: Pr; threadId: string }) {
  const rpc = useRpc<typeof threadPrsRpcContract>();
  const fail = (what: string) => () => toast.error(`Could not ${what}.`);
  const other = pr.role === "ours" ? "mentioned" : "ours";
  return (
    <li className="group flex min-w-0 items-center gap-2 py-0.5 text-sm">
      <span
        className={`size-2 shrink-0 rounded-full ${pr.standing ? DOT[pr.standing] : "bg-muted"}`}
        aria-hidden
      />
      <a
        href={pr.url}
        target="_blank"
        rel="noreferrer"
        className="min-w-0 flex-1 truncate hover:underline"
        title={[
          `${pr.repo}#${pr.number}: ${pr.title}`,
          pr.author ? `by ${pr.author}` : null,
          pr.reason ? `${pr.decidedBy === "ai" ? "Claude" : pr.decidedBy}: ${pr.reason}` : null,
        ]
          .filter(Boolean)
          .join("\n")}
      >
        <span className="text-muted-foreground">{pr.repo.split("/")[1]}#{pr.number}</span> {pr.title}
      </a>
      <span className="shrink-0 text-xs text-muted-foreground">{whereItStands(pr)}</span>
      <span className="hidden shrink-0 gap-1 group-hover:flex">
        <button
          type="button"
          className="text-xs text-muted-foreground hover:text-foreground"
          title={other === "ours" ? "This thread works on it" : "This thread only mentions it"}
          onClick={() =>
            void rpc
              .call("setRole", { threadId, prKey: pr.prKey, role: other })
              .catch(fail("change it"))
          }
        >
          {other === "ours" ? "ours" : "mentioned"}
        </button>
        <button
          type="button"
          className="text-xs text-muted-foreground hover:text-foreground"
          title={pr.source === "manual" ? "Unlink" : "Dismiss: never link it to this thread again"}
          onClick={() =>
            void rpc.call("unlink", { threadId, prKey: pr.prKey }).catch(fail("remove it"))
          }
        >
          ✕
        </button>
      </span>
    </li>
  );
}

function LinkField({ threadId }: { threadId: string }) {
  const rpc = useRpc<typeof threadPrsRpcContract>();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!value.trim()) return;
    setBusy(true);
    try {
      await rpc.call("link", { threadId, reference: value.trim() });
      setValue("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not link it.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="mt-1 flex gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Link a PR: URL or owner/repo#12"
        className="min-w-0 flex-1 rounded border border-border bg-transparent px-1.5 py-0.5 text-xs"
        disabled={busy}
      />
      <button
        type="submit"
        className="rounded border border-border px-1.5 text-xs disabled:opacity-50"
        disabled={busy || !value.trim()}
      >
        Link
      </button>
    </form>
  );
}

function PullRequestsSection({
  threadId,
  hideWhenEmpty = false,
}: ExperimentalThreadInfoProps & { hideWhenEmpty?: boolean }) {
  const { data } = experimental_useRpcKeyedQuery({
    contract: threadPrsRpcContract,
    method: "pullRequests",
    keys: [threadId],
  });
  const rpc = useRpc<typeof threadPrsRpcContract>();
  const [showMentioned, setShowMentioned] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const view = data?.[threadId];
  const prs = view?.pullRequests ?? [];
  const own = prs.filter((pr) => pr.role !== "mentioned");
  const mentioned = prs.filter((pr) => pr.role === "mentioned");
  if (hideWhenEmpty && prs.length === 0) return null;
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
  return (
    <InfoSection
      label="Pull requests"
      count={own.length || undefined}
      trailing={
        <button
          type="button"
          className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
          title="Re-check now: new messages, unsure ones, and every PR's status"
          disabled={refreshing}
          onClick={() => void refresh()}
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      }
    >
      {own.length > 0 ? (
        <ul>
          {own.map((pr) => (
            <PrRow key={pr.prKey} pr={pr} threadId={threadId} />
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">No pull requests of this thread yet.</p>
      )}
      {mentioned.length > 0 && (
        <div className="mt-1">
          <button
            type="button"
            className="text-xs text-muted-foreground hover:text-foreground"
            onClick={() => setShowMentioned((v) => !v)}
          >
            {showMentioned ? "▾" : "▸"} Mentioned ({mentioned.length})
          </button>
          {showMentioned && (
            <ul className="opacity-80">
              {mentioned.map((pr) => (
                <PrRow key={pr.prKey} pr={pr} threadId={threadId} />
              ))}
            </ul>
          )}
        </div>
      )}
      <LinkField threadId={threadId} />
    </InfoSection>
  );
}

/** In the card beside the conversation: only for threads that have pull requests. */
function PullRequestsCardSection(props: ExperimentalThreadContextCardProps) {
  return <PullRequestsSection {...props} hideWhenEmpty />;
}

export default definePluginApp((app) => {
  // The side panel's Info tab: always there, also in panes too narrow for the card.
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
    card: { section: PullRequestsCardSection },
  });
});
