import {
  cliCommand,
  defineRpcContract,
  PluginCliError,
  type BbPluginApi,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import type { MarksChange } from "../domain/attention.js";
import {
  changeToDto,
  markDtoSchema,
  marksChangeDtoSchema,
  MAX_THREAD_IDS,
  threadIdsSchema,
} from "../domain/wire.js";
import {
  BbThreadTree,
  migrateLegacyKv,
  RealtimeMarksPublisher,
  SqliteMarksRepository,
} from "./adapters.js";
import { AttentionService } from "./service.js";

const threadIdInput = z.object({ threadId: z.string().min(1) }).strict();
const threadIdsInput = z.object({ threadIds: threadIdsSchema }).strict();

/** Spread into the plugin's RPC contract. */
export const attentionRpcMethods = {
  listDoneForNowMarks: {
    input: z.null(),
    output: z.object({ marks: z.array(markDtoSchema) }).strict(),
  },
  markDoneForNow: { input: threadIdsInput, output: marksChangeDtoSchema },
  markNeedsMe: { input: threadIdsInput, output: marksChangeDtoSchema },
  markSubThreadsDoneForNow: {
    input: threadIdInput,
    output: marksChangeDtoSchema,
  },
  markSubThreadsNeedsMe: { input: threadIdInput, output: marksChangeDtoSchema },
};

/** The same methods as a contract, for the windows' typed `useRpc`. */
export const attentionRpcContract = defineRpcContract(attentionRpcMethods);

const JSON_OPTION = {
  type: "boolean",
  description: "Emit machine-readable JSON",
} as const;

const SUB_THREADS_OPTION = {
  type: "boolean",
  description: "Apply to every sub-thread of the given threads instead",
} as const;

function threadIdsFrom(raw: string | readonly string[] | undefined): string[] {
  const ids = (Array.isArray(raw) ? raw : raw ? [raw] : [])
    .map((id: string) => id.trim())
    .filter((id: string) => id.length > 0);
  if (ids.length === 0) {
    throw new PluginCliError("Give at least one thread id.", {
      code: "missing_thread_ids",
    });
  }
  if (ids.length > MAX_THREAD_IDS) {
    throw new PluginCliError(`At most ${MAX_THREAD_IDS} thread ids at once.`, {
      code: "too_many_thread_ids",
    });
  }
  return ids;
}

function describeChange(change: MarksChange): string {
  const done = change.upserted.length;
  const needsMe = change.removed.length;
  if (done > 0) return `Marked ${done} thread(s) done for now.`;
  if (needsMe > 0) return `Marked ${needsMe} thread(s) as needing you again.`;
  return "Nothing to change.";
}

/** Wires the attention domain to bb: storage, tree, realtime, RPC and CLI. */
export async function createAttentionServer(bb: BbPluginApi) {
  const repository = SqliteMarksRepository.open(bb);
  const migrated = await migrateLegacyKv(bb, repository);
  if (migrated > 0) {
    bb.log.info(`moved ${migrated} done-for-now marks into data.db`);
  }
  const service = new AttentionService(
    repository,
    new BbThreadTree(bb),
    new RealtimeMarksPublisher(bb),
  );

  const rpcHandlers = {
    async listDoneForNowMarks() {
      return { marks: service.marks() };
    },
    async markDoneForNow({ threadIds }: { threadIds: string[] }) {
      return changeToDto(service.markDoneForNow(threadIds));
    },
    async markNeedsMe({ threadIds }: { threadIds: string[] }) {
      return changeToDto(service.markNeedsMe(threadIds));
    },
    async markSubThreadsDoneForNow({ threadId }: { threadId: string }) {
      return changeToDto(await service.markSubThreadsDoneForNow(threadId));
    },
    async markSubThreadsNeedsMe({ threadId }: { threadId: string }) {
      return changeToDto(await service.markSubThreadsNeedsMe(threadId));
    },
  };

  async function runMark(
    raw: string | readonly string[] | undefined,
    doneForNow: boolean,
    subThreads: boolean | undefined,
    json: boolean | undefined,
  ) {
    const ids = threadIdsFrom(raw);
    let change: MarksChange;
    if (subThreads) {
      const changes = await Promise.all(
        ids.map((id) =>
          doneForNow
            ? service.markSubThreadsDoneForNow(id)
            : service.markSubThreadsNeedsMe(id),
        ),
      );
      change = {
        upserted: changes.flatMap((c) => c.upserted),
        removed: changes.flatMap((c) => c.removed),
      };
    } else {
      change = doneForNow
        ? service.markDoneForNow(ids)
        : service.markNeedsMe(ids);
    }
    return {
      exitCode: 0,
      stdout: json ? JSON.stringify(changeToDto(change)) : describeChange(change),
    };
  }

  const cliCommands = {
    done: cliCommand({
      summary: "Mark threads done for now: grey provider icon until new activity",
      positionals: [
        {
          name: "threadIds",
          description: "Thread ids",
          required: true,
          variadic: true,
        },
      ],
      options: { "sub-threads": SUB_THREADS_OPTION, json: JSON_OPTION },
      async run(input) {
        return runMark(
          input.positionals.threadIds,
          true,
          input.options["sub-threads"],
          input.options.json,
        );
      },
    }),
    undone: cliCommand({
      summary: "Mark threads as needing you again: colored provider icon",
      positionals: [
        {
          name: "threadIds",
          description: "Thread ids",
          required: true,
          variadic: true,
        },
      ],
      options: { "sub-threads": SUB_THREADS_OPTION, json: JSON_OPTION },
      async run(input) {
        return runMark(
          input.positionals.threadIds,
          false,
          input.options["sub-threads"],
          input.options.json,
        );
      },
    }),
    "list-done": cliCommand({
      summary:
        "List done-for-now marks (a mark stops counting once the thread has new activity)",
      options: { json: JSON_OPTION },
      async run(input) {
        const marks = service.marks();
        return {
          exitCode: 0,
          stdout: input.options.json
            ? JSON.stringify({ marks })
            : marks.length === 0
              ? "No done-for-now marks."
              : marks
                  .map(
                    (m) =>
                      `${m.threadId}  marked ${new Date(m.since).toISOString()}`,
                  )
                  .join("\n"),
        };
      },
    }),
  };

  return { rpcHandlers, cliCommands };
}
