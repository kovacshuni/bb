import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { ThreadText } from "../domain/detect.js";
import type { ThreadReader } from "../domain/ports.js";

type EventTypes = NonNullable<
  Parameters<BbPluginApi["sdk"]["threads"]["events"]["list"]>[0]["types"]
>;
const EVENT_TYPES = ["item/completed", "client/turn/requested"] as unknown as EventTypes;

const PAGE = 100;
const MAX_PAGES = 200;
const MAX_TEXT = 200_000;

type Json = Record<string, unknown>;
const asObject = (v: unknown): Json | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : null;
const asString = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const clip = (s: string) => (s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) : s);

/**
 * The texts a thread produced, from bb's stored events: what I and other
 * threads sent it (`client/turn/requested`), and each finished item: agent
 * messages, commands and their output, tool results (`item/completed`).
 */
export function textsOfEvent(event: { seq: number; type: string; data: unknown }): ThreadText[] {
  const data = asObject(event.data);
  if (data === null) return [];
  if (event.type === "client/turn/requested") {
    const input = Array.isArray(data.input) ? data.input : [];
    const text = input
      .map((part) => asString(asObject(part)?.text))
      .filter((t): t is string => t !== null)
      .join("\n");
    return text ? [{ seq: event.seq, kind: "user", text: clip(text), command: null }] : [];
  }
  if (event.type !== "item/completed") return [];
  const item = asObject(data.item);
  if (item === null) return [];
  switch (item.type) {
    case "agentMessage": {
      const text = asString(item.text);
      return text ? [{ seq: event.seq, kind: "agent", text: clip(text), command: null }] : [];
    }
    case "commandExecution": {
      const command = asString(item.command);
      const output = asString(item.aggregatedOutput);
      const out: ThreadText[] = [];
      if (command) out.push({ seq: event.seq, kind: "command", text: clip(command), command });
      if (output) out.push({ seq: event.seq, kind: "command-output", text: clip(output), command });
      return out;
    }
    case "toolCall": {
      const result = asString(item.result) ?? asString(JSON.stringify(item.result ?? ""));
      const args = asString(typeof item.arguments === "string" ? item.arguments : JSON.stringify(item.arguments ?? ""));
      const text = [args, result].filter(Boolean).join("\n");
      return text ? [{ seq: event.seq, kind: "tool", text: clip(text), command: null }] : [];
    }
    default:
      return [];
  }
}

export class BbThreadReader implements ThreadReader {
  constructor(private readonly bb: BbPluginApi) {}

  async thread(threadId: string) {
    try {
      const thread = (await this.bb.sdk.threads.get({ threadId })) as unknown as Json;
      const t = asObject(thread.thread) ?? thread;
      return {
        title: asString(t.title) ?? asString(t.displayTitle) ?? threadId,
        createdAt: typeof t.createdAt === "number" ? t.createdAt : 0,
      };
    } catch {
      return null;
    }
  }

  async textsSince(threadId: string, afterSeq: number) {
    const texts: ThreadText[] = [];
    let lastSeq = afterSeq;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const events = (await this.bb.sdk.threads.events.list({
        threadId,
        afterSeq: lastSeq,
        limit: PAGE,
        types: EVENT_TYPES,
      })) as unknown as { seq: number; type: string; data: unknown }[];
      for (const event of events) {
        texts.push(...textsOfEvent(event));
        lastSeq = Math.max(lastSeq, Number(event.seq));
      }
      if (events.length < PAGE) break;
    }
    return { texts, lastSeq };
  }
}
