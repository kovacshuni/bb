import type { defineRpcContract as DefineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

// The SDK's defineRpcContract only returns its argument with types attached. The app imports this file too,
// and the app bundle cannot load the SDK's server entry, so the same identity function lives here.
const defineRpcContract: typeof DefineRpcContract = ((contract: unknown) => contract) as typeof DefineRpcContract;

export const THREAD_PRS_PLUGIN_ID = "thread-prs";
export const MAX_KEYS = 200;

/** Every read of a thread's PRs depends on this tag. */
export function threadTag(threadId: string): string {
  return `thread:${threadId}`;
}

const standing = z.enum(["needs-me", "waiting-on-others", "done"]);

export const summarySchema = z
  .object({
    standing: standing.nullable(),
    needsMe: z.number(),
    waitingOnOthers: z.number(),
    done: z.number(),
    unknown: z.number(),
    changedAt: z.number().nullable(),
  })
  .strict();

export const threadViewSchema = z
  .object({
    summary: summarySchema,
    pullRequests: z.array(
      z
        .object({
          prKey: z.string(),
          repo: z.string(),
          number: z.number(),
          url: z.string(),
          title: z.string(),
          author: z.string().nullable(),
          role: z.enum(["ours", "mentioned", "unsure"]),
          source: z.enum(["manual", "detected"]),
          decidedBy: z.enum(["rule", "ai", "manual"]),
          reason: z.string().nullable(),
          state: z.enum(["draft", "open", "merged", "closed"]).nullable(),
          checks: z.enum(["pending", "passing", "failing", "none"]).nullable(),
          review: z.enum(["required", "approved", "changes_requested", "none"]).nullable(),
          mergeable: z.enum(["clean", "conflicts", "unknown"]).nullable(),
          failingChecks: z.number(),
          runningChecks: z.number(),
          standing: standing.nullable(),
        })
        .strict(),
    ),
  })
  .strict();

const threadPr = z.object({ threadId: z.string().min(1), prKey: z.string().min(1) }).strict();
const ok = z.object({ ok: z.literal(true) }).strict();

/** Published: other plugins (the sidebar) read `pullRequests` by thread id. */
export const threadPrsRpcContract = defineRpcContract({
  pullRequests: {
    experimental_description:
      "Each thread's pull requests (its own and the ones it only mentions) and a summary of where its own stand, keyed by thread id.",
    input: z.object({ keys: z.array(z.string().min(1)).min(1).max(MAX_KEYS) }).strict(),
    output: z.record(z.string(), threadViewSchema),
    keyTags: (key: string) => [threadTag(key)],
  },
  link: {
    experimental_description: "Link a pull request (URL or owner/repo#n) to a thread as its own.",
    input: z.object({ threadId: z.string().min(1), reference: z.string().min(1).max(500) }).strict(),
    output: z.object({ prKey: z.string() }).strict(),
  },
  unlink: {
    experimental_description:
      "Remove a pull request from a thread; a detected one stays dismissed so detection never re-adds it.",
    input: threadPr,
    output: ok,
  },
  setRole: {
    experimental_description: "Mark a linked pull request as the thread's own or only mentioned.",
    input: threadPr.extend({ role: z.enum(["ours", "mentioned"]) }).strict(),
    output: ok,
  },
  refresh: {
    experimental_description:
      "Re-check the thread now: scan new messages, judge again what was left unsure, and fetch every linked pull request's status.",
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: ok,
  },
});
