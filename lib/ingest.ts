import "server-only";
import { z } from "zod";
import { CATEGORIES, DEFAULT_SUBJECTS, type Category } from "./constants";
import { crossref, openLibrary, titleMatch } from "./catalogue";
import { embedText, indexPending, itemText } from "./embed";
import { chunkSections, extractDocument, extractHtml, extOf, type Extracted, type Meta } from "./extract";
import { fetchPublic } from "./fetch-public";
import { aiConfigured } from "./env";
import { HOUSE_RULES, structured } from "./ai/client";
import { must, type DB } from "./supabase/server";
import type { Item } from "./types";

export const yearOf = (d: string | null | undefined) => {
  const m = d?.match(/^(-?\d{1,4})/);
  return m ? Number(m[1]) : null;
};
const validDate = (d: string | undefined | null) => (d && /^-?\d{1,4}(-\d{2}(-\d{2})?)?$/.test(d) ? d : null);

const TitlePage = z.object({
  title: z.string().nullable(), authors: z.array(z.string()), publisher: z.string().nullable(),
  publication_date: z.string().nullable().describe("Year of this edition, or YYYY-MM or YYYY-MM-DD if printed"),
  category: z.enum(["book", "journal", "paper", "news", "online", "policy_brief", "report", "essay"]),
  subject: z.string().nullable(),
  source_region: z.string().nullable().describe("Country or region the publication comes from, only if the text shows it"),
});

async function readTitlePage(db: DB, x: Extracted, subjects: string[], fileName: string | null) {
  const opening = x.sections.slice(0, 6).map((s) => s.text).join("\n\n").slice(0, 9000);
  if (opening.length < 80) return null;
  const { data } = await structured(db, {
    task: "metadata", schema: TitlePage, effort: "low",
    system: `${HOUSE_RULES}\n\nIdentify the bibliographic details of a document from its opening pages. Use null for anything the text does not state; do not fill gaps from memory. For subject, choose the closest of: ${subjects.join("; ")}.`,
    content: [{ type: "text", text: `${fileName ? `File name: ${fileName}\n\n` : ""}<opening>\n${opening}\n</opening>` }],
  });
  return data;
}

/** Extracts, splits and indexes a document. `fill` also completes bibliographic fields the reader has not set. */
export async function processDocument(db: DB, item: Item, x: Extracted, o: { fill: boolean; useAi: boolean; userId: string; deadline: number }) {
  const chunks = chunkSections(x.sections);
  const chars = chunks.reduce((s, c) => s + c.text.length, 0);
  const patch: Partial<Item> & Record<string, unknown> = {
    doc_pages: x.pages, doc_chars: chars, doc_error: null,
    // A scan has pages but almost no text on them.
    doc_status: chars === 0 || (x.pages && chars / x.pages < 40) ? "no_text" : "ready",
  };
  const warnings: string[] = [];

  if (o.fill) {
    let meta: Meta & { category?: Category; subject?: string | null; source_region?: string | null } = x.meta;
    if (o.useAi && aiConfigured()) {
      try {
        const { data: s } = await db.from("user_settings").select("custom_subjects").maybeSingle();
        const ai = await readTitlePage(db, x, [...DEFAULT_SUBJECTS, ...(s?.custom_subjects ?? [])], item.file_name);
        if (ai) meta = {
          ...meta, title: ai.title ?? meta.title, authors: ai.authors.length ? ai.authors : meta.authors, publisher: ai.publisher ?? meta.publisher,
          publication_date: validDate(ai.publication_date) ?? meta.publication_date, category: ai.category, subject: ai.subject, source_region: ai.source_region,
        };
      } catch (e) {
        warnings.push(`Title page not read by AI: ${(e as Error).message}`);
      }
    }
    if (meta.isbn || meta.doi) {
      // Identifiers found in the text give exact catalogue records; failure here only means fewer details.
      const hit = await (meta.doi ? crossref({ doi: meta.doi }) : openLibrary({ isbn: meta.isbn })).then((h) => h[0], () => undefined);
      if (hit?.title && (!meta.title || titleMatch(meta.title, hit.title) >= 0.6)) {
        meta = { ...hit, ...Object.fromEntries(Object.entries(meta).filter(([, v]) => v && (!Array.isArray(v) || v.length))) };
        if (hit.cover) patch.cover_url = hit.cover;
      }
    }
    if (meta.title) patch.title = meta.title.replace(/\s+/g, " ").slice(0, 600);
    if (meta.authors?.length) patch.authors = meta.authors;
    if (!item.publisher && meta.publisher) patch.publisher = meta.publisher;
    if (!item.publication_date || validDate(meta.publication_date)) patch.publication_date = validDate(meta.publication_date) ?? item.publication_date;
    if (meta.category && meta.category in CATEGORIES) patch.category = meta.category;
    if (!item.subject && meta.subject) patch.subject = meta.subject;
    if (!item.source_region && meta.source_region) patch.source_region = meta.source_region;
    if (!item.isbn && meta.isbn) patch.isbn = meta.isbn;
    if (!item.doi && meta.doi) patch.doi = meta.doi;
    if (!item.cover_url && meta.image) patch.cover_url = meta.image;
    if (patch.publication_date !== undefined) patch.publication_year = yearOf(patch.publication_date);
  }

  if (x.cover && !item.cover_path && !patch.cover_url && !item.cover_url) {
    const path = `${o.userId}/${item.id}/cover.${x.cover.mime.split("/")[1].replace("jpeg", "jpg")}`;
    const up = await db.storage.from("documents").upload(path, x.cover.data, { contentType: x.cover.mime, upsert: true });
    if (!up.error) patch.cover_path = path;
  }

  const removed = await db.from("chunks").delete().eq("item_id", item.id);
  if (removed.error) throw new Error(removed.error.message);
  for (let i = 0; i < chunks.length; i += 300) {
    const { error } = await db.from("chunks").insert(chunks.slice(i, i + 300).map((c) => ({ item_id: item.id, idx: c.idx, page: c.page, locator: c.locator, content: c.text })));
    if (error) throw new Error(error.message);
  }
  must({ ...(await db.from("items").update({ ...patch, embedding: null }).eq("id", item.id)), data: true });

  let indexed = true;
  try {
    indexed = !(await indexPending(db, { itemId: item.id, deadline: o.deadline })).remaining;
  } catch (e) {
    indexed = false;
    warnings.push(`Search by meaning is not ready for this document: ${(e as Error).message}`);
  }
  return { status: patch.doc_status as string, chunks: chunks.length, indexed, warnings, title: (patch.title as string) ?? item.title };
}

/** Fetches a link and works out what it is. Linked PDFs are kept as files; web pages are kept as readable text. */
export async function readUrl(url: string) {
  const got = await fetchPublic(url);
  const isPdf = /application\/pdf/i.test(got.contentType) || got.body.subarray(0, 5).toString() === "%PDF-";
  if (isPdf) {
    const name = decodeURIComponent(new URL(got.url).pathname.split("/").pop() || "document.pdf");
    const fileName = extOf(name) === "pdf" ? name : `${name}.pdf`;
    return { kind: "pdf" as const, url: got.url, fileName, body: got.body, x: await extractDocument(got.body, fileName) };
  }
  if (!/html|xml|text\/plain/i.test(got.contentType)) throw new Error(`This link leads to a ${got.contentType || "file of unknown type"}, which cannot be read. Links to web pages and PDFs work.`);
  const charset = got.contentType.match(/charset=([\w-]+)/i)?.[1] ?? "utf-8";
  let html: string;
  try { html = new TextDecoder(charset).decode(got.body); } catch { html = got.body.toString("utf8"); }
  return { kind: "html" as const, url: got.url, fileName: null, body: got.body, x: await extractHtml(html, got.url) };
}

export const itemVector = (i: Parameters<typeof itemText>[0]) => embedText(itemText(i));
