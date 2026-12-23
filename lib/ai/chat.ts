import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { CATEGORIES, ENTRY_KINDS, STATUSES, type EntryKind } from "../constants";
import { search } from "../search";
import { longDate } from "../stats";
import type { DB } from "../supabase/server";
import type { ChatMessage, Chunk, Citation, Item } from "../types";
import { AiError, HOUSE_RULES, MODEL, anthropic, fallbackParams, friendly, logRun } from "./client";
import { loadEntries, loadItems } from "./corpus";
import { MAX_DOC_CHARS, loadChunks, place } from "./tasks";

type Ref = Omit<Citation, "n" | "quote">;
export type ChatEvent =
  | { t: "status"; v: string } | { t: "text"; v: string } | { t: "cite"; v: Citation }
  | { t: "done"; id: string; scope: Record<string, unknown> } | { t: "error"; v: string };

/** Documents up to about 30,000 tokens are always read whole. Longer ones are searched, unless a full read is requested. */
const WHOLE = 120_000;

const RULES = `${HOUSE_RULES}

You answer questions using the reader's own library, documents and notes, which you reach through the search tools and any document supplied. Search before answering anything about what they have read, thought or saved, and search again with different wording if the first results are thin. Base what you say about their records on the search results, so each claim carries a citation.

Keep two kinds of knowledge apart. Lead with what their records show. If general knowledge would help, put it last under the exact heading "## Beyond your records", so they can tell it from their own material. Leave the heading out when you have nothing to add there. If the records hold nothing on a question, say so plainly first.

An entry marked as the reader's own words can show what they think. A quotation they saved, or a book they own, shows only what they have read. Do not say a work influenced them unless a record says so or they have confirmed it; say what they read and when instead.

Answer at the length the question needs, in prose, using a list only for things that are really a list.`;

export async function* runChat(db: DB, o: { question: string; history: ChatMessage[]; item: Item | null; wholeDocument: boolean }): AsyncGenerator<ChatEvent | { t: "result"; content: string; citations: Citation[]; scope: Record<string, unknown> }> {
  const sources = new Map<string, Ref>(); // search result "source" → record
  const queue: ChatEvent[] = [];
  const scope: Record<string, unknown> = {};

  const tools = [
    betaZodTool({
      name: "search_notebook",
      description: "Search the reader's library by meaning and by keyword: passages from uploaded documents, saved quotations, their own notes, opinions and reflections, and concepts. Returns the best matches with their source and date.",
      inputSchema: z.object({
        query: z.string().describe("What to look for, in natural language"),
        only: z.enum(["everything", "own_notes", "documents"]).describe("own_notes: what the reader saved or wrote. documents: text of works they uploaded."),
        author: z.string().nullable().describe("Limit to works by this author, exactly as it appears in the library"),
        limit: z.number().int().describe("How many results, 5 to 25"),
      }),
      eager_input_streaming: true,
      run: async ({ query, only, author, limit }) => {
        queue.push({ t: "status", v: `Searching for “${query}”` });
        const kinds = only === "own_notes" ? ["entry"] : only === "documents" ? ["chunk", "item"] : ["chunk", "entry", "item"];
        const { hits } = await search(db, { q: query, kinds, author: author ?? undefined, limit: Math.min(25, Math.max(5, limit)) });
        const found = hits.filter((h) => h.body.trim());
        if (!found.length) return "No matches.";
        return found.map((h) => {
          const source = `${h.ref_type}:${h.ref_id}`;
          const what = h.ref_type === "entry" ? `${ENTRY_KINDS[h.entry_kind as EntryKind]} (${h.entry_kind === "quotation" || h.entry_kind === "passage" ? "someone else's words, saved by the reader" : "the reader's own words"})` : h.ref_type === "chunk" ? "Passage from a document" : "The reader's notes on a work";
          sources.set(source, { type: h.ref_type as Ref["type"], id: h.ref_id, item_id: h.item_id, label: h.title ?? ENTRY_KINDS[h.entry_kind as EntryKind], date: h.ref_type === "entry" ? h.dated : null, page: h.page, locator: h.locator });
          return {
            type: "search_result" as const, source, title: `${what}: ${h.title ?? "untitled"}${h.authors?.length ? `, ${h.authors.join(", ")}` : ""} [${h.dated}${place(h) ? `, ${place(h)}` : ""}]`,
            content: [{ type: "text" as const, text: h.body }], citations: { enabled: true },
          };
        });
      },
    }),
    betaZodTool({
      name: "list_library",
      description: "List every work in the reader's library with author, type, subject, reading status and dates. Use it for questions about what they have read, about gaps, or before recommending works.",
      inputSchema: z.object({}),
      eager_input_streaming: true,
      run: async () => {
        queue.push({ t: "status", v: "Looking through your library" });
        const items = await loadItems(db);
        return items.map((i) => `${i.title} | ${i.authors.join(", ") || "unknown author"} | ${CATEGORIES[i.category]} | ${i.subject ?? "no subject"} | ${STATUSES[i.status]}${i.finished_on ? ` ${i.finished_on}` : ""} | added ${i.created_at.slice(0, 10)}`).join("\n") || "The library is empty.";
      },
    }),
    betaZodTool({
      name: "read_own_statements",
      description: "Read the reader's own opinions, arguments, reflections and questions in date order, optionally on one topic. Use it to compare views over time, find contradictions or gather everything they think about a subject.",
      inputSchema: z.object({ topic: z.string().nullable().describe("A topic label or word to filter by, or null for all") }),
      eager_input_streaming: true,
      run: async ({ topic }) => {
        queue.push({ t: "status", v: topic ? `Reading your notes on ${topic}` : "Reading your notes" });
        const t = topic?.toLowerCase();
        const own = (await loadEntries(db, ["opinion", "argument", "reflection", "observation", "question", "daily", "unfinished", "research_idea"]))
          .filter((e) => !t || [e.topic, e.title, e.body, ...e.tags].some((s) => s?.toLowerCase().includes(t)));
        if (!own.length) return "No matching notes.";
        const out = [];
        let used = 0;
        for (const e of own) {
          if ((used += e.body.length) > 160_000) break;
          const source = `entry:${e.id}`;
          sources.set(source, { type: "entry", id: e.id, item_id: e.item_id, label: e.title || `${ENTRY_KINDS[e.kind]} of ${longDate(e.entry_date)}`, date: e.entry_date, page: null, locator: e.page_ref });
          out.push({ type: "search_result" as const, source, title: `${ENTRY_KINDS[e.kind]} (the reader's own words): ${e.title ?? e.topic ?? "untitled"} [${e.entry_date}]`, content: [{ type: "text" as const, text: [e.body, e.open_questions].filter(Boolean).join("\n") }], citations: { enabled: true } });
        }
        if (out.length < own.length) scope.notes_read = `${out.length} of ${own.length}`;
        return out.reverse();
      },
    }),
  ];

  // A document under discussion is supplied up front, split into citable passages.
  const first: Anthropic.Beta.BetaContentBlockParam[] = [];
  let docChunks: Chunk[] = [];
  if (o.item) {
    const all = await loadChunks(db, o.item.id);
    const chars = all.reduce((n, c) => n + c.content.length, 0);
    if (chars > MAX_DOC_CHARS && o.wholeDocument) throw new AiError("This document is too long to read whole. Turn off “Read the whole document” to answer from its most relevant passages.");
    if (chars <= WHOLE || o.wholeDocument) docChunks = all;
    else {
      yield { t: "status", v: "Finding the relevant passages" };
      const { hits } = await search(db, { q: o.question, kinds: ["chunk"], itemId: o.item.id, limit: 30, keepAll: true });
      const ids = new Set(hits.map((h) => h.ref_id));
      docChunks = all.filter((c) => c.idx < 4 || ids.has(c.id));
    }
    scope.passages = docChunks.length;
    scope.passages_total = all.length;
    if (docChunks.length) {
      first.push({
        type: "document", title: o.item.title.slice(0, 480), citations: { enabled: true }, cache_control: { type: "ephemeral" },
        context: `${o.item.authors.length ? `By ${o.item.authors.join(", ")}. ` : ""}${docChunks.length < all.length ? `These are the ${docChunks.length} passages most relevant to the question, out of ${all.length}. Say so if the answer may lie elsewhere in the work.` : "This is the complete text."}`,
        source: { type: "content", content: docChunks.map((c) => ({ type: "text" as const, text: c.content })) },
      });
    }
    first.push({ type: "text", text: `The conversation is about “${o.item.title}”, a work in the reader's library.${docChunks.length ? "" : " Its text is not available, only its catalogue entry and the reader's notes, which you can search. Say so."}` });
  }

  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  const past = o.history.slice(-20);
  while (past.length && past[0].role !== "user") past.shift();
  for (const m of past) messages.push({ role: m.role, content: m.content.replace(/\[\^\d+\]/g, "") });
  messages.push({ role: "user", content: o.question });
  if (first.length) {
    const head = messages[0];
    messages[0] = { role: "user", content: [...first, { type: "text", text: head.content as string }] };
  }

  let content = "";
  const citations: Citation[] = [];
  const cite = (ref: Ref, quote: string): number => {
    const known = citations.find((c) => c.type === ref.type && c.id === ref.id);
    if (known) return known.n;
    citations.push({ ...ref, quote: quote.length > 600 ? `${quote.slice(0, 600)}…` : quote, n: citations.length + 1 });
    return citations.length;
  };

  try {
    const runner = anthropic().beta.messages.toolRunner({
      model: MODEL, max_tokens: 32000, max_iterations: 10, stream: true,
      // Send the whole conversation each time rather than letting the API hold a copy between turns.
      thread: false, system: RULES, tools, messages,
      output_config: { effort: "medium" }, ...fallbackParams,
    });
    yield { t: "status", v: "Thinking" };
    for await (const stream of runner) {
      while (queue.length) yield queue.shift()!;
      let blockCites: number[] = [];
      for await (const ev of stream) {
        if (ev.type === "content_block_start" && ev.content_block.type === "text") {
          blockCites = [];
          if (content && !/\s$/.test(content) && ev.index === 0) { content += "\n\n"; yield { t: "text", v: "\n\n" }; }
        } else if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
          content += ev.delta.text;
          yield { t: "text", v: ev.delta.text };
        } else if (ev.type === "content_block_delta" && ev.delta.type === "citations_delta") {
          const c = ev.delta.citation;
          let n: number | null = null;
          const before = citations.length;
          if (c.type === "search_result_location") {
            const ref = sources.get(c.source);
            if (ref) n = cite(ref, c.cited_text);
          } else if (c.type === "content_block_location" && o.item) {
            const chunk = docChunks[c.start_block_index];
            if (chunk) n = cite({ type: "chunk", id: chunk.id, item_id: o.item.id, label: o.item.title, date: null, page: chunk.page, locator: chunk.locator }, c.cited_text);
          }
          if (n !== null) {
            if (citations.length > before) yield { t: "cite", v: citations[citations.length - 1] };
            if (!blockCites.includes(n)) blockCites.push(n);
          }
        } else if (ev.type === "content_block_stop" && blockCites.length) {
          const marks = blockCites.map((n) => `[^${n}]`).join("");
          content += marks;
          blockCites = [];
          yield { t: "text", v: marks };
        }
      }
      const msg = await stream.finalMessage();
      await logRun(db, o.item ? "chat_document" : "chat_assistant", msg.model, msg.usage, scope);
      if (msg.stop_reason === "refusal") throw new AiError("The model declined to answer this. Try rephrasing the question.");
      if (msg.stop_reason === "max_tokens") { content += "\n\n*This answer was cut off because it grew too long.*"; break; }
    }
  } catch (e) {
    throw friendly(e);
  }
  if (!content.trim()) throw new AiError("The model returned no answer. Try again.");
  yield { t: "result", content, citations, scope };
}
