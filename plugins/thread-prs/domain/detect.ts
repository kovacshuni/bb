import { prKey, type PrKey, type PullRequestRef } from "./model.js";

/** Where in a thread a text came from. */
export type ItemKind = "agent" | "user" | "command" | "command-output" | "tool";

/** One piece of thread text to scan. */
export interface ThreadText {
  seq: number;
  kind: ItemKind;
  text: string;
  /** For command output: the command that printed it. */
  command: string | null;
}

/** A PR reference found in the text, not yet checked with GitHub. */
export interface Candidate {
  ref: PullRequestRef;
  prKey: PrKey;
  seq: number;
  kind: ItemKind;
  command: string | null;
  /** The text around the match, for the judge. */
  snippet: string;
}

const NAME = "[A-Za-z0-9][A-Za-z0-9_.-]*";
const HOST = "github.com";

const PATTERNS: { re: RegExp; host?: string }[] = [
  // https://github.com/owner/repo/pull/97, with any /files, #comment suffix
  { re: new RegExp(`https?://(?:www\\.)?github\\.com/(${NAME})/(${NAME})/pull/(\\d+)`, "g") },
  // https://api.github.com/repos/owner/repo/pulls/97
  { re: new RegExp(`https?://api\\.github\\.com/repos/(${NAME})/(${NAME})/pulls/(\\d+)`, "g") },
  // owner/repo#97, GitHub's own reference style; not inside a URL or path
  { re: new RegExp(`(?<![\\w/.:-])(${NAME})/(${NAME})#(\\d+)\\b`, "g") },
];

// #97, PR 97, PR #97, pull request #97: needs a repo from context.
const BARE = /(?<![\w/#])(?:#|\bPR\s*#?|\bpull request\s*#?)(\d{1,7})\b/gi;

const SNIPPET_RADIUS = 240;

function snippetAround(text: string, start: number, end: number): string {
  const from = Math.max(0, start - SNIPPET_RADIUS);
  const to = Math.min(text.length, end + SNIPPET_RADIUS);
  return `${from > 0 ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`;
}

function repoOf(ref: PullRequestRef): string {
  return `${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}`;
}

/**
 * Finds every PR reference in the texts. A bare number (#97) is taken only
 * when its repo is clear: the one repo referenced in full in the same text,
 * otherwise the thread's one known repo. GitHub later drops anything that is
 * not a real PR, so a wrong guess never becomes a link.
 */
export function findCandidates(
  texts: readonly ThreadText[],
  threadRepos: readonly { owner: string; repo: string }[] = [],
): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const add = (item: ThreadText, ref: PullRequestRef, start: number, end: number) => {
    const key = prKey(ref);
    const dedupe = `${item.seq}|${key}`;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    out.push({
      ref,
      prKey: key,
      seq: item.seq,
      kind: item.kind,
      command: item.command,
      snippet: snippetAround(item.text, start, end),
    });
  };

  for (const item of texts) {
    const covered: [number, number][] = [];
    const reposHere = new Map<string, PullRequestRef>();
    for (const { re } of PATTERNS) {
      re.lastIndex = 0;
      for (const match of item.text.matchAll(re)) {
        const start = match.index;
        const end = start + match[0].length;
        if (covered.some(([s, e]) => start >= s && start < e)) continue;
        covered.push([start, end]);
        const ref: PullRequestRef = {
          host: HOST,
          owner: match[1]!,
          repo: match[2]!.replace(/\.git$/i, ""),
          number: Number(match[3]),
        };
        reposHere.set(repoOf(ref), ref);
        add(item, ref, start, end);
      }
    }

    const contextRepos =
      reposHere.size > 0
        ? [...reposHere.values()].map((r) => ({ owner: r.owner, repo: r.repo }))
        : threadRepos;
    const uniqueRepos = new Map(
      contextRepos.map((r) => [`${r.owner.toLowerCase()}/${r.repo.toLowerCase()}`, r]),
    );
    if (uniqueRepos.size !== 1) continue;
    const [context] = uniqueRepos.values();
    BARE.lastIndex = 0;
    for (const match of item.text.matchAll(BARE)) {
      const start = match.index;
      const end = start + match[0].length;
      if (covered.some(([s, e]) => start >= s && start < e)) continue;
      add(
        item,
        { host: HOST, owner: context!.owner, repo: context!.repo, number: Number(match[1]) },
        start,
        end,
      );
    }
  }
  return out;
}

/** Parses one PR reference a person typed: any full form above. */
export function parsePrReference(input: string): PullRequestRef | null {
  const found = findCandidates([
    { seq: 0, kind: "user", text: input.trim(), command: null },
  ]);
  return found.length === 1 ? found[0]!.ref : null;
}
