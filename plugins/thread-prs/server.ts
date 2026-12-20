import {
  cliCommand,
  defineCli,
  experimental_PluginRpcRefusal,
  PluginCliError,
  type BbPluginApi,
} from "@get-bb/plugin-sdk";
import { GhGitHub } from "./server/github.js";
import { ClaudeRelevanceJudge } from "./server/judge.js";
import { SqliteRepository } from "./server/repository.js";
import { RefusedError, ThreadPrsService, type ThreadView } from "./server/service.js";
import { BbThreadReader } from "./server/thread-reader.js";
import { threadPrsRpcContract, threadTag } from "./server/contract.js";

export { threadPrsRpcContract } from "./server/contract.js";

const POLL_TICK_MS = 15_000;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function refusal(e: unknown): never {
  if (e instanceof RefusedError) {
    throw new experimental_PluginRpcRefusal({ code: "invalid", message: e.message });
  }
  throw e;
}

function describe(view: ThreadView): string {
  if (view.pullRequests.length === 0) return "No pull requests.";
  const s = view.summary;
  const head = s.standing
    ? `Own: ${s.needsMe} need you, ${s.waitingOnOthers} waiting on others, ${s.done} done${s.unknown ? `, ${s.unknown} not fetched yet` : ""}.`
    : "No own pull requests.";
  const lines = view.pullRequests.map(
    (pr) =>
      `${pr.role.padEnd(9)} ${`${pr.repo}#${pr.number}`.padEnd(40)} ${(pr.state ?? "?").padEnd(6)} ${(pr.standing ?? "").padEnd(17)} ${pr.title}${pr.reason ? `  (${pr.decidedBy}: ${pr.reason})` : ""}`,
  );
  return [head, ...lines].join("\n");
}

const JSON_OPTION = { type: "boolean", description: "Emit machine-readable JSON" } as const;

export default function threadPrsPlugin(bb: BbPluginApi) {
  const service = new ThreadPrsService(
    SqliteRepository.open(bb),
    new GhGitHub(),
    new ClaudeRelevanceJudge(),
    new BbThreadReader(bb),
    { threadsChanged: (ids) => ids.length > 0 && bb.rpc.experimental_invalidate(ids.map(threadTag)) },
    { info: (m) => bb.log.info(m), warn: (m) => bb.log.warn(m) },
  );

  const scan = (threadId: string, fromStart = false) =>
    service.scanThread(threadId, fromStart).catch((e: unknown) => {
      bb.log.warn(`scanning ${threadId} failed: ${e instanceof Error ? e.message : String(e)}`);
    });

  // A finished turn is when new text exists; failed turns can carry PR links too.
  bb.events.on("thread.idle", ({ thread }) => void scan(thread.id));
  bb.events.on("thread.failed", ({ thread }) => void scan(thread.id));

  bb.rpc.register(threadPrsRpcContract, {
    pullRequests({ keys }) {
      return service.view(keys);
    },
    async link({ threadId, reference }) {
      try {
        return { prKey: await service.link(threadId, reference) };
      } catch (e) {
        return refusal(e);
      }
    },
    unlink({ threadId, prKey }) {
      try {
        service.unlink(threadId, prKey);
        return { ok: true as const };
      } catch (e) {
        return refusal(e);
      }
    },
    setRole({ threadId, prKey, role }) {
      try {
        service.setRole(threadId, prKey, role);
        return { ok: true as const };
      } catch (e) {
        return refusal(e);
      }
    },
    async refresh({ threadId }) {
      try {
        await service.refreshThread(threadId);
      } catch (e) {
        throw new experimental_PluginRpcRefusal({
          code: "conflict",
          message: e instanceof Error ? e.message : String(e),
        });
      }
      return { ok: true as const };
    },
  });

  bb.background.service("poll", {
    async start(signal) {
      while (!signal.aborted) {
        try {
          await service.poll();
        } catch (e) {
          bb.log.warn(`polling pull requests failed: ${e instanceof Error ? e.message : String(e)}`);
        }
        await sleep(POLL_TICK_MS, signal);
      }
    },
  });

  const cliError = (e: unknown): never => {
    if (e instanceof RefusedError) throw new PluginCliError(e.message, { code: "refused" });
    throw e;
  };

  bb.cli.register(
    defineCli({
      name: bb.pluginId,
      summary: "The GitHub pull requests that belong to each thread",
      description:
        "Pull requests are found in a thread's messages and command output, judged as the thread's own or only mentioned, and polled on GitHub in batches. Link, unlink, re-judge and scan by hand here.",
      commands: {
        list: cliCommand({
          summary: "Show a thread's pull requests and where its own stand",
          positionals: [{ name: "threadId", description: "Thread id", required: true }],
          options: { json: JSON_OPTION },
          async run(input) {
            const id = input.positionals.threadId;
            const view = service.view([id])[id]!;
            return { exitCode: 0, stdout: input.options.json ? JSON.stringify(view) : describe(view) };
          },
        }),
        link: cliCommand({
          summary: "Link a pull request to a thread as its own",
          positionals: [
            { name: "threadId", description: "Thread id", required: true },
            { name: "reference", description: "PR URL or owner/repo#n", required: true },
          ],
          async run(input) {
            try {
              const key = await service.link(input.positionals.threadId, input.positionals.reference);
              return { exitCode: 0, stdout: `Linked ${key}.` };
            } catch (e) {
              return cliError(e);
            }
          },
        }),
        unlink: cliCommand({
          summary: "Remove a pull request from a thread (a detected one stays dismissed)",
          positionals: [
            { name: "threadId", description: "Thread id", required: true },
            { name: "reference", description: "PR URL, owner/repo#n or key", required: true },
          ],
          async run(input) {
            try {
              const id = input.positionals.threadId;
              const key = service.resolveLinked(id, input.positionals.reference);
              service.unlink(id, key);
              return { exitCode: 0, stdout: `Unlinked ${key}.` };
            } catch (e) {
              return cliError(e);
            }
          },
        }),
        role: cliCommand({
          summary: "Mark a linked pull request as the thread's own or only mentioned",
          positionals: [
            { name: "threadId", description: "Thread id", required: true },
            { name: "reference", description: "PR URL, owner/repo#n or key", required: true },
            { name: "role", description: "ours or mentioned", required: true },
          ],
          async run(input) {
            const role = input.positionals.role;
            if (role !== "ours" && role !== "mentioned") {
              throw new PluginCliError("role must be ours or mentioned", { code: "invalid_role" });
            }
            try {
              const id = input.positionals.threadId;
              const key = service.resolveLinked(id, input.positionals.reference);
              service.setRole(id, key, role);
              return { exitCode: 0, stdout: `${key} is now ${role}.` };
            } catch (e) {
              return cliError(e);
            }
          },
        }),
        scan: cliCommand({
          summary: "Scan threads from their start for pull request references (backfill)",
          positionals: [
            { name: "threadIds", description: "Thread ids", required: true, variadic: true },
          ],
          options: {
            "sub-threads": {
              type: "boolean",
              description: "Scan every sub-thread of the given threads too",
            },
          },
          async run(input) {
            const raw = input.positionals.threadIds;
            const ids = [...(Array.isArray(raw) ? raw : [raw])].filter(Boolean) as string[];
            if (input.options["sub-threads"]) {
              const result = await bb.sdk.threads.experimental_listDescendants({ threadIds: ids });
              for (const row of result.threads) ids.push(...row.descendantIds);
            }
            let failed = 0;
            for (const id of new Set(ids)) {
              try {
                await service.scanThread(id, true);
              } catch (e) {
                failed += 1;
                bb.log.warn(`scanning ${id} failed: ${e instanceof Error ? e.message : String(e)}`);
              }
            }
            const views = service.view([...new Set(ids)]);
            const linked = Object.values(views).reduce((n, v) => n + v.pullRequests.length, 0);
            return {
              exitCode: failed > 0 ? 1 : 0,
              stdout: `Scanned ${new Set(ids).size} thread(s)${failed ? `, ${failed} failed (see plugin log)` : ""}; ${linked} pull request link(s) now.`,
            };
          },
        }),
      },
    }),
  );
}
