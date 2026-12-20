import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import type {
  ChecksState,
  Instant,
  MergeableState,
  PrKey,
  PrState,
  PullRequestRef,
  PullRequestStatus,
  ReviewState,
} from "../domain/model.js";
import { prKey } from "../domain/model.js";
import type { GitHub } from "../domain/ports.js";

/** PRs in one GraphQL request. */
const BATCH = 25;
const TIMEOUT_MS = 30_000;
const RATE_LIMIT_PAUSE_MS = 60_000;

// bb's server may not have Homebrew on PATH when started as an app.
function ghBinary(): string {
  for (const path of ["/opt/homebrew/bin/gh", "/usr/local/bin/gh"]) {
    if (existsSync(path)) return path;
  }
  return "gh";
}

function runGh(args: string[]): Promise<{ stdout: string; stderr: string; failed: boolean }> {
  return new Promise((resolve, reject) => {
    execFile(
      ghBinary(),
      args,
      { timeout: TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        // gh exits non-zero when GraphQL reports errors for some fields, and
        // still prints the data for the rest.
        if (error && !stdout) {
          reject(new Error(`gh failed: ${stderr.trim() || error.message}`));
          return;
        }
        resolve({ stdout, stderr, failed: error !== null });
      },
    );
  });
}

const PR_FIELDS = `number title url state isDraft createdAt
  author { login } headRefName mergeable reviewDecision
  commits(last: 1) { nodes { commit { statusCheckRollup { state contexts(first: 1) {
    checkRunCountsByState { state count } statusContextCountsByState { state count } } } } } }`;

const FAILING = new Set(["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"]);
const RUNNING = new Set(["IN_PROGRESS", "QUEUED", "PENDING", "WAITING", "REQUESTED", "EXPECTED"]);

function countChecks(rollup: Json | null): { failing: number; running: number } {
  const contexts = obj(rollup?.contexts);
  const rows = [
    ...((contexts?.checkRunCountsByState as unknown[] | undefined) ?? []),
    ...((contexts?.statusContextCountsByState as unknown[] | undefined) ?? []),
  ];
  let failing = 0;
  let running = 0;
  for (const row of rows) {
    const state = str(obj(row)?.state) ?? "";
    const count = Number(obj(row)?.count ?? 0);
    if (FAILING.has(state)) failing += count;
    else if (RUNNING.has(state)) running += count;
  }
  return { failing, running };
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : null;
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

function mapState(state: string | null, isDraft: boolean): PrState {
  if (state === "MERGED") return "merged";
  if (state === "CLOSED") return "closed";
  return isDraft ? "draft" : "open";
}

function mapChecks(rollup: string | null): ChecksState {
  switch (rollup) {
    case "SUCCESS":
      return "passing";
    case "FAILURE":
    case "ERROR":
      return "failing";
    case "PENDING":
    case "EXPECTED":
      return "pending";
    default:
      return "none";
  }
}

function mapReview(decision: string | null): ReviewState {
  switch (decision) {
    case "APPROVED":
      return "approved";
    case "CHANGES_REQUESTED":
      return "changes_requested";
    case "REVIEW_REQUIRED":
      return "required";
    default:
      return "none";
  }
}

function mapMergeable(value: string | null): MergeableState {
  if (value === "MERGEABLE") return "clean";
  if (value === "CONFLICTING") return "conflicts";
  return "unknown";
}

export function statusFromGraphQL(
  key: PrKey,
  pr: Json,
  now: Instant,
): Omit<PullRequestStatus, "changedAt"> {
  const commit = obj(obj((obj(pr.commits)?.nodes as unknown[] | undefined)?.[0])?.commit);
  const opened = str(pr.createdAt);
  const rollup = obj(commit?.statusCheckRollup);
  const counts = countChecks(rollup);
  return {
    prKey: key,
    url: str(pr.url) ?? "",
    title: str(pr.title) ?? "",
    author: str(obj(pr.author)?.login),
    headRef: str(pr.headRefName),
    openedAt: opened ? Date.parse(opened) : null,
    state: mapState(str(pr.state), pr.isDraft === true),
    checks: mapChecks(str(rollup?.state)),
    review: mapReview(str(pr.reviewDecision)),
    mergeable: mapMergeable(str(pr.mergeable)),
    failingChecks: counts.failing,
    runningChecks: counts.running,
    fetchedAt: now,
  };
}

/** GitHub through the `gh` CLI and its login, in batched GraphQL requests. */
export class GhGitHub implements GitHub {
  private pausedUntil = 0;
  private login: string | null | undefined;

  async viewer(): Promise<string | null> {
    if (this.login !== undefined) return this.login;
    try {
      const { stdout } = await runGh(["api", "user", "--jq", ".login"]);
      this.login = stdout.trim() || null;
    } catch {
      return null; // retried on the next call
    }
    return this.login;
  }

  async fetch(
    refs: readonly PullRequestRef[],
    now: Instant,
  ): Promise<Map<PrKey, PullRequestStatus | null>> {
    const out = new Map<PrKey, PullRequestStatus | null>();
    if (Date.now() < this.pausedUntil) {
      throw new Error(`GitHub rate limit: paused until ${new Date(this.pausedUntil).toISOString()}`);
    }
    for (let start = 0; start < refs.length; start += BATCH) {
      const batch = refs.slice(start, start + BATCH);
      const query = `query {\n${batch
        .map(
          (ref, i) =>
            `p${i}: repository(owner: ${JSON.stringify(ref.owner)}, name: ${JSON.stringify(ref.repo)}) { pullRequest(number: ${ref.number}) { ${PR_FIELDS} } }`,
        )
        .join("\n")}\n}`;
      const { stdout, stderr } = await runGh(["api", "graphql", "-f", `query=${query}`]);
      if (/rate limit|secondary rate|abuse detection/i.test(stderr + stdout)) {
        this.pausedUntil = Date.now() + RATE_LIMIT_PAUSE_MS;
        throw new Error("GitHub rate limit: pausing for a minute");
      }
      let data: Json | null = null;
      try {
        data = obj(obj(JSON.parse(stdout))?.data);
      } catch {
        throw new Error(`gh returned unreadable output: ${stderr.trim() || stdout.slice(0, 200)}`);
      }
      batch.forEach((ref, i) => {
        const pr = obj(obj(data?.[`p${i}`])?.pullRequest);
        // Not found, not a PR (an issue number), or no access: not a link.
        out.set(prKey(ref), pr ? { ...statusFromGraphQL(prKey(ref), pr, now), changedAt: now } : null);
      });
    }
    return out;
  }
}
