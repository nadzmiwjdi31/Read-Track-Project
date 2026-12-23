import { revalidatePath } from "next/cache";
import { route } from "@/lib/http";
import { processDocument, readUrl, yearOf } from "@/lib/ingest";
import { ITEM_COLS } from "@/lib/ai/corpus";
import { must } from "@/lib/supabase/server";
import type { Item } from "@/lib/types";

export const maxDuration = 300;

export const POST = route(async ({ db, user, req }) => {
  const started = Date.now();
  const { url, useAi = false } = (await req.json()) as { url: string; useAi?: boolean };
  let parsed: URL;
  try { parsed = new URL(url.trim()); } catch { throw new Error("That does not look like a link. Paste the full address, beginning with https://."); }
  const existing = must(await db.from("items").select("id, title").eq("url", parsed.href).limit(1)) as { id: string; title: string }[];
  if (existing.length) return { id: existing[0].id, title: existing[0].title, duplicate: true };

  const got = await readUrl(parsed.href);
  const m = got.x.meta;
  const video = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com)$/.test(parsed.hostname);
  const row = {
    title: (m.title ?? got.fileName ?? parsed.hostname).slice(0, 600), authors: m.authors ?? [], publisher: m.publisher ?? null, url: parsed.href,
    publication_date: m.publication_date ?? null, publication_year: yearOf(m.publication_date), doi: m.doi ?? null,
    category: video ? "video" : got.kind === "pdf" ? "paper" : m.doi ? "journal" : "online",
    cover_url: m.image?.startsWith("https://") ? m.image : null, file_name: got.fileName, file_mime: got.kind === "pdf" ? "application/pdf" : null, file_size: got.kind === "pdf" ? got.body.length : null,
    doc_status: "processing",
  };
  const item = must(await db.from("items").insert(row).select(ITEM_COLS).single()) as unknown as Item;
  if (got.kind === "pdf") {
    const path = `${user.id}/${item.id}/source.pdf`;
    const up = await db.storage.from("documents").upload(path, got.body, { contentType: "application/pdf" });
    if (!up.error) await db.from("items").update({ file_path: path }).eq("id", item.id);
  }
  try {
    const r = await processDocument(db, item, got.x, { fill: got.kind === "pdf" || useAi, useAi, userId: user.id, deadline: started + 240_000 });
    return { id: item.id, title: r.title, duplicate: false, status: r.status, chunks: r.chunks, warnings: r.warnings };
  } catch (e) {
    await db.from("items").update({ doc_status: "failed", doc_error: (e as Error).message.slice(0, 500) }).eq("id", item.id);
    throw e;
  } finally {
    revalidatePath("/", "layout");
  }
});
