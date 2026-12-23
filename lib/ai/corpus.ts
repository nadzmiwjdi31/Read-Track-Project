import "server-only";
import { CATEGORIES, ENTRY_KINDS, OWN_VOICE, STATUSES, type EntryKind } from "../constants";
import { fetchAll, type DB } from "../supabase/server";
import type { EntryWithItem, Item } from "../types";
import { longDate } from "../stats";
import { RefBook } from "./refs";

export const ENTRY_COLS = "id, kind, title, body, open_questions, topic, tags, item_id, chunk_id, page_ref, entry_date, resolved, is_demo, created_at, updated_at, item:items(id, title, authors)";
export const ITEM_COLS = "id, title, authors, publisher, publication_date, publication_year, category, subject, tags, status, progress, rating, notes, main_arguments, url, isbn, doi, source_region, perspective, started_on, finished_on, cover_url, cover_path, file_path, file_name, file_mime, file_size, doc_status, doc_error, doc_pages, doc_chars, is_demo, created_at, updated_at";

export const loadItems = (db: DB) => fetchAll<Item>((a, b) => db.from("items").select(ITEM_COLS).order("created_at", { ascending: false }).order("id").range(a, b));
export const loadEntries = (db: DB, kinds?: EntryKind[]) =>
  fetchAll<EntryWithItem>((a, b) => {
    let q = db.from("entries").select(ENTRY_COLS);
    if (kinds) q = q.in("kind", kinds);
    return q.order("entry_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b);
  });

/** Roughly 150,000 tokens of notes per request. Beyond this the oldest entries are left out and the result says so. */
const BUDGET = 600_000;

export type Coverage = { entries: number; entries_total: number; items: number; items_total: number };

export function writeEntries(book: RefBook, entries: EntryWithItem[], budget = BUDGET) {
  const parts: string[] = [];
  let used = 0, n = 0;
  for (const e of entries) {
    const text = [e.body, e.open_questions && `Open questions: ${e.open_questions}`].filter(Boolean).join("\n");
    if (used + text.length > budget) break;
    const alias = book.add("E", {
      type: "entry", id: e.id, item_id: e.item_id, date: e.entry_date, page: null, locator: e.page_ref, text: `${e.title ?? ""}\n${text}`,
      label: e.title || `${ENTRY_KINDS[e.kind]} of ${longDate(e.entry_date)}`,
    });
    const own = OWN_VOICE.includes(e.kind);
    parts.push(`<entry ref="${alias}" kind="${ENTRY_KINDS[e.kind]}" voice="${own ? "the reader's own words" : "someone else's words, saved by the reader"}" date="${e.entry_date}"${e.topic ? ` topic="${esc(e.topic)}"` : ""}${e.item ? ` source="${esc(e.item.title)}"` : ""}${e.kind === "question" ? ` resolved="${e.resolved}"` : ""}>
${e.title ? `${e.title}\n` : ""}${text}
</entry>`);
    used += text.length;
    n++;
  }
  return { xml: `<entries>\n${parts.join("\n")}\n</entries>`, included: n };
}

export function writeLibrary(book: RefBook, items: Item[], budget = 200_000) {
  const parts: string[] = [];
  let used = 0, n = 0;
  for (const i of items) {
    const text = [i.main_arguments, i.notes].filter(Boolean).join("\n").slice(0, 4000);
    if (used + text.length + i.title.length > budget) break;
    const alias = book.add("S", { type: "item", id: i.id, item_id: i.id, date: i.created_at.slice(0, 10), page: null, locator: null, label: i.title, text: `${i.title}\n${i.authors.join(", ")}\n${text}` });
    parts.push(`<source ref="${alias}" type="${CATEGORIES[i.category]}" status="${STATUSES[i.status]}"${i.publication_date ? ` published="${i.publication_date}"` : ""}${i.subject ? ` subject="${esc(i.subject)}"` : ""}${i.source_region ? ` region="${esc(i.source_region)}"` : ""}${i.perspective ? ` perspective="${esc(i.perspective)}"` : ""}>
${i.title}${i.authors.length ? `, by ${i.authors.join(", ")}` : ""}${i.tags.length ? `\nTags: ${i.tags.join(", ")}` : ""}${text ? `\nThe reader's notes: ${text}` : ""}
</source>`);
    used += text.length + i.title.length;
    n++;
  }
  return { xml: `<library>\n${parts.join("\n")}\n</library>`, included: n };
}

export async function loadCorpus(db: DB, kinds?: EntryKind[]) {
  const book = new RefBook();
  const [entries, items] = await Promise.all([loadEntries(db, kinds), loadItems(db)]);
  const e = writeEntries(book, entries), l = writeLibrary(book, items);
  const coverage: Coverage = { entries: e.included, entries_total: entries.length, items: l.included, items_total: items.length };
  return { book, entries, items, xml: `${l.xml}\n\n${e.xml}`, coverage };
}

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
