import { z } from "zod";
import { runChat, type ChatEvent } from "@/lib/ai/chat";
import { ITEM_COLS } from "@/lib/ai/corpus";
import { route } from "@/lib/http";
import { must } from "@/lib/supabase/server";
import type { ChatMessage, Item } from "@/lib/types";

export const maxDuration = 300;

const Body = z.object({ chat_id: z.uuid().nullable(), item_id: z.uuid().nullable(), question: z.string().trim().min(1, "Write a question first.").max(8000), whole: z.boolean().default(false) });

/** Streams newline-delimited JSON events. The exchange is stored only once the answer is complete. */
export const POST = route(async ({ db, req }) => {
  const body = Body.parse(await req.json());
  const item = body.item_id ? (must(await db.from("items").select(ITEM_COLS).eq("id", body.item_id).maybeSingle()) as unknown as Item | null) : null;
  if (body.item_id && !item) throw new Error("That entry no longer exists.");
  const history = body.chat_id ? (must(await db.from("messages").select("*").eq("chat_id", body.chat_id).order("created_at")) as ChatMessage[]) : [];

  const enc = new TextEncoder();
  let open = true;
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (e: ChatEvent | { t: "chat"; v: string }) => { if (open) ctrl.enqueue(enc.encode(`${JSON.stringify(e)}\n`)); };
      try {
        for await (const ev of runChat(db, { question: body.question, history, item, wholeDocument: body.whole })) {
          if (!open) return;
          if (ev.t !== "result") { send(ev); continue; }
          const chatId = body.chat_id ?? (must(await db.from("chats").insert({ item_id: body.item_id, title: body.question.slice(0, 90) }).select("id").single()) as { id: string }).id;
          must(await db.from("messages").insert({ chat_id: chatId, role: "user", content: body.question }).select("id").single());
          const row = must(await db.from("messages").insert({ chat_id: chatId, role: "assistant", content: ev.content, citations: ev.citations, scope: ev.scope }).select("id").single()) as { id: string };
          await db.from("chats").update({ updated_at: new Date().toISOString() }).eq("id", chatId);
          send({ t: "chat", v: chatId });
          send({ t: "done", id: row.id, scope: ev.scope });
        }
      } catch (e) {
        console.error(e);
        send({ t: "error", v: e instanceof Error ? e.message : "Something went wrong." });
      } finally {
        if (open) ctrl.close();
      }
    },
    cancel() { open = false; },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
});
