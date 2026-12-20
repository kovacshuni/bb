// The Claude API for this plugin, the same setup as my-pr-dashboard's Jira triage: credentials from the
// `ant auth login` profile (or ANTHROPIC_API_KEY when set), structured output with a JSON schema, refusal
// fallback on the server. The answer is validated with zod before the domain sees it.
//
// The base URL is pinned instead of read from ANTHROPIC_BASE_URL: bb runs Claude Code, whose environment can
// point that variable at an endpoint that does not take the profile's sign-in. THREAD_PRS_API_URL overrides it.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { JudgeCase, KnownPr, RoleDecision } from "../domain/linking.js";
import type { RelevanceJudge } from "../domain/ports.js";

export const MODEL = "claude-sonnet-5-5";

let client: Anthropic | null = null;
function claude(): Anthropic {
  client ??= new Anthropic({
    baseURL: process.env.THREAD_PRS_API_URL ?? "https://api.anthropic.com",
  });
  return client;
}

/** One line for logs and the Info tab: what went wrong and, for sign-in problems, the fix. */
export function failure(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
    return `The Claude API refused the sign-in (${e.status}). Run \`ant auth login\`.`;
  if (e instanceof Anthropic.RateLimitError) return "The Claude API is rate limiting.";
  if (e instanceof Anthropic.APIError && e.status) return `The Claude API answered ${e.status}: ${e.message}`;
  const message = e instanceof Error ? e.message : String(e);
  if (/authentication method|profile/i.test(message))
    return `No Claude API credentials: run \`ant auth login\`. (${message})`;
  if (/invalid_grant|has expired and no refresh is available/i.test(message))
    return `The Claude API sign-in has expired: run \`ant auth login\`. (${message})`;
  return `Calling the Claude API failed: ${message}`;
}

const SYSTEM = `You decide which GitHub pull requests belong to a chat thread in which a coding agent works for one person.

A pull request belongs to the thread ("ours") when the thread works on it: it opened it, pushed to it, fixes or
updates it, reviews it as its task, or waits for it to be merged as part of its job. It is only "mentioned" when the
thread refers to it without working on it: an upstream or dependency fix, an example, a related change by someone
else, a PR that shows up in a log or a list.

You get the thread's title, the pull requests the thread already has (whether each is its own or only mentioned,
and its state), and, for each pull request to decide, GitHub's facts (title, author, whether the author is the
person, whether it was opened after the thread started, its branch) and the places in the thread where it appears:
the text around it and what kind of text that was (the person's message, the agent's message, a command, a
command's output, a tool result). Use the thread's existing pull requests as context. Decide every pull request
you are given, with one short sentence of reason.`;

const SCHEMA = {
  type: "object",
  properties: {
    decisions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          prKey: { type: "string" },
          role: { type: "string", enum: ["ours", "mentioned"] },
          reason: { type: "string" },
        },
        required: ["prKey", "role", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["decisions"],
  additionalProperties: false,
} as const;

const answerSchema = z.object({
  decisions: z.array(
    z.object({
      prKey: z.string(),
      role: z.enum(["ours", "mentioned"]),
      reason: z.string(),
    }),
  ),
});

export class JudgeError extends Error {}

export class ClaudeRelevanceJudge implements RelevanceJudge {
  async judge(
    thread: { title: string; known: readonly KnownPr[] },
    cases: readonly JudgeCase[],
  ): Promise<RoleDecision[]> {
    if (cases.length === 0) return [];
    let response;
    try {
      response = await claude().beta.messages.create({
        model: MODEL,
        max_tokens: 4000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
        system: SYSTEM,
        messages: [
          {
            role: "user",
            content: `<thread_title>${thread.title}</thread_title>\n\n<thread_pull_requests>\n${JSON.stringify(thread.known, null, 1)}\n</thread_pull_requests>\n\n<pull_requests_to_decide>\n${JSON.stringify(cases, null, 1)}\n</pull_requests_to_decide>\n\nDecide each pull request to decide by its prKey.`,
          },
        ],
      });
    } catch (e) {
      throw new JudgeError(failure(e));
    }
    if (response.stop_reason === "refusal") throw new JudgeError("Claude declined to judge these pull requests.");
    if (response.stop_reason === "max_tokens") throw new JudgeError("Claude's answer was cut off.");
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new JudgeError("Claude's answer was not JSON.");
    }
    const parsed = answerSchema.safeParse(json);
    if (!parsed.success) throw new JudgeError("Claude's answer did not match the schema.");
    const asked = new Set(cases.map((c) => c.prKey));
    return parsed.data.decisions.filter((d) => asked.has(d.prKey));
  }
}
