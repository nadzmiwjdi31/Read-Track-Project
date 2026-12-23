"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { CATEGORIES, ENTRY_KINDS, NODE_TYPES, STATUSES } from "./constants";
import { embedText, entryText, indexPending, itemText, resetIndex } from "./embed";
import { crossref, openLibrary, type CatalogueHit } from "./catalogue";
import { yearOf } from "./ingest";
import { must, requireUser, type DB } from "./supabase/server";
import { deleteDemo, insertDemo } from "./demo";

export type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

/** Runs a mutation for the signed-in user, refreshes the interface and reports problems as readable text. */
async function act<T>(fn: (db: DB, userId: string) => Promise<T>): Promise<Result<T>> {
  try {
    const { db, user } = await requireUser();
    const data = await fn(db, user.id);
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join(" ") };
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}
const check = (r: { error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); };

const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const text = (max: number) => z.string().trim().max(max, `Text is limited to ${max.toLocaleString("en")} characters.`).nullish().transform((v) => v || null);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a full date.").nullish().or(z.literal("")).transform((v) => v || null);
const list = (max: number) => z.array(z.string()).default([]).transform((a) => [...new Map(a.map((s) => s.trim()).filter(Boolean).map((s) => [s.toLowerCase(), s])).values()].slice(0, max));
const id = z.uuid("That record could not be found.");

// ───────────── library ─────────────

const ItemInput = z.object({
  title: z.string().trim().min(1, "Give the entry a title.").max(600, "The title is too long."),
  authors: list(40), publisher: text(300),
  publication_date: z.string().trim().nullish().transform((v) => v || null).refine((v) => !v || /^-?\d{1,4}(-\d{2}(-\d{2})?)?$/.test(v), "Write the publication date as a year, or as YYYY-MM or YYYY-MM-DD."),
  category: z.enum(keys(CATEGORIES)), subject: text(120), tags: list(40), status: z.enum(keys(STATUSES)),
  progress: z.number().int().min(0).max(100).default(0), rating: z.number().int().min(1).max(5).nullish().transform((v) => v ?? null),
  notes: text(200_000), main_arguments: text(100_000),
  url: text(2000).refine((v) => !v || /^https?:\/\//i.test(v), "Links must begin with http:// or https://."),
  isbn: text(20), doi: text(200), source_region: text(120), perspective: text(200),
  started_on: day, finished_on: day, cover_url: text(2000).refine((v) => !v || /^https:\/\//i.test(v), "Cover links must begin with https://."),
});
export type ItemInput = z.input<typeof ItemInput>;

export async function saveItem(input: ItemInput, itemId?: string): Promise<Result<{ id: string }>> {
  return act(async (db) => {
    const v = ItemInput.parse(input);
    const row = { ...v, progress: v.status === "completed" ? 100 : v.progress, publication_year: yearOf(v.publication_date), embedding: await embedText(itemText(v)) };
    const res = itemId ? await db.from("items").update(row).eq("id", id.parse(itemId)).select("id").maybeSingle() : await db.from("items").insert(row).select("id").single();
    const saved = must(res) as { id: string } | null;
    if (!saved) throw new Error("That entry no longer exists.");
    return saved;
  });
}

/** Quick changes from the reading view. Starting and finishing dates are filled in as the status changes. */
export async function updateReading(itemId: string, patch: { status?: keyof typeof STATUSES; progress?: number; rating?: number | null }) {
  return act(async (db) => {
    const p = z.object({ status: z.enum(keys(STATUSES)).optional(), progress: z.number().int().min(0).max(100).optional(), rating: z.number().int().min(1).max(5).nullable().optional() }).parse(patch);
    const cur = must(await db.from("items").select("status, progress, started_on, finished_on").eq("id", id.parse(itemId)).single()) as { status: string; progress: number; started_on: string | null; finished_on: string | null };
    const today = new Date().toISOString().slice(0, 10);
    const row: Record<string, unknown> = { ...p };
    if (p.status === "reading" && !cur.started_on) row.started_on = today;
    if (p.status === "completed") { row.progress = 100; if (!cur.finished_on) row.finished_on = today; }
    check(await db.from("items").update(row).eq("id", itemId));
  });
}

export async function deleteItem(itemId: string) {
  return act(async (db, userId) => {
    const folder = `${userId}/${id.parse(itemId)}`;
    const { data: files } = await db.storage.from("documents").list(folder);
    if (files?.length) check(await db.storage.from("documents").remove(files.map((f) => `${folder}/${f.name}`)));
    check(await db.from("items").delete().eq("id", itemId));
  });
}

/** Creates the record a file will be attached to. Returns the existing entry when the same file was added before. */
export async function createForUpload(input: { title: string; authors: string[]; publication_date: string | null; file_name: string; file_size: number; file_mime: string; file_hash: string }): Promise<Result<{ id: string; duplicate: boolean; userId: string }>> {
  return act(async (db, userId) => {
    const existing = must(await db.from("items").select("id").eq("file_hash", input.file_hash).limit(1)) as { id: string }[];
    if (existing.length) return { id: existing[0].id, duplicate: true, userId };
    const row = must(await db.from("items").insert({
      title: input.title.trim().slice(0, 600) || input.file_name, authors: input.authors, publication_date: input.publication_date, publication_year: yearOf(input.publication_date),
      file_name: input.file_name.slice(0, 300), file_size: input.file_size, file_mime: input.file_mime, file_hash: input.file_hash, doc_status: "processing",
    }).select("id").single()) as { id: string };
    return { id: row.id, duplicate: false, userId };
  });
}
export async function setUploadResult(itemId: string, r: { file_path?: string; error?: string }) {
  return act(async (db) => check(await db.from("items").update(r.error ? { doc_status: "failed", doc_error: r.error.slice(0, 500), file_hash: null } : { file_path: r.file_path }).eq("id", id.parse(itemId))));
}

export async function lookUp(q: { title: string; author: string; isbn: string; doi: string; category: string }): Promise<Result<CatalogueHit[]>> {
  return act(async () => {
    if (!q.title.trim() && !q.isbn.trim() && !q.doi.trim()) throw new Error("Enter a title, ISBN or DOI to look up.");
    const book = async () => openLibrary(q.isbn.trim() ? { isbn: q.isbn.replace(/[\s-]/g, "") } : { title: q.title, author: q.author || undefined });
    const paper = async () => crossref(q.doi.trim() ? { doi: q.doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//, "") } : { title: q.title, author: q.author });
    const order = q.doi.trim() || ["journal", "paper", "report", "policy_brief"].includes(q.category) ? [paper, book] : [book, paper];
    let reached = false;
    for (const f of order) {
      try { const hits = await f(); reached = true; if (hits.length) return hits; } catch { /* try the next catalogue */ }
    }
    throw new Error(reached ? "Neither Open Library nor Crossref has a match. Check the spelling or fill in the details by hand." : "Open Library and Crossref could not be reached. Try again later or fill in the details by hand.");
  });
}

// ───────────── commonplace book ─────────────

const EntryInput = z.object({
  kind: z.enum(keys(ENTRY_KINDS)), title: text(300), body: z.string().trim().min(1, "Write something before saving.").max(200_000, "This entry is too long."),
  open_questions: text(20_000), topic: text(120), tags: list(40), item_id: z.uuid().nullish().or(z.literal("")).transform((v) => v || null),
  chunk_id: z.uuid().nullish().transform((v) => v ?? null), page_ref: text(60), entry_date: day.transform((v) => v ?? new Date().toISOString().slice(0, 10)), resolved: z.boolean().default(false),
});
export type EntryInput = z.input<typeof EntryInput>;

export async function saveEntry(input: EntryInput, entryId?: string): Promise<Result<{ id: string }>> {
  return act(async (db) => {
    const v = EntryInput.parse(input);
    const row = { ...v, embedding: await embedText(entryText(v)) };
    const res = entryId ? await db.from("entries").update(row).eq("id", id.parse(entryId)).select("id").maybeSingle() : await db.from("entries").insert(row).select("id").single();
    const saved = must(res) as { id: string } | null;
    if (!saved) throw new Error("That entry no longer exists.");
    return saved;
  });
}
export async function setResolved(entryId: string, resolved: boolean) {
  return act(async (db) => check(await db.from("entries").update({ resolved }).eq("id", id.parse(entryId))));
}
export async function deleteEntry(entryId: string) {
  return act(async (db) => check(await db.from("entries").delete().eq("id", id.parse(entryId))));
}

// ───────────── graph ─────────────

const End = z.object({ type: z.enum(["item", "entry", "node"]), id });
export async function addEdge(input: { source: { type: string; id: string }; target: { type: string; id: string }; relation: string }) {
  return act(async (db) => {
    const v = z.object({ source: End, target: End, relation: z.string().trim().min(1, "Describe the relationship.").max(200) }).parse(input);
    if (v.source.id === v.target.id) throw new Error("Choose two different records.");
    const { error } = await db.from("edges").insert({ source_type: v.source.type, source_id: v.source.id, target_type: v.target.type, target_id: v.target.id, relation: v.relation, origin: "user", status: "confirmed" });
    if (error) throw new Error(error.code === "23505" ? "That connection already exists." : error.message);
  });
}
export async function reviewEdge(edgeId: string, status: "confirmed" | "rejected" | "suggested") {
  return act(async (db) => check(await db.from("edges").update({ status: z.enum(["confirmed", "rejected", "suggested"]).parse(status) }).eq("id", id.parse(edgeId))));
}
export async function deleteEdge(edgeId: string) {
  return act(async (db) => check(await db.from("edges").delete().eq("id", id.parse(edgeId))));
}
export async function saveNode(input: { type: string; label: string; description: string }): Promise<Result<{ id: string }>> {
  return act(async (db) => {
    const v = z.object({ type: z.enum(keys(NODE_TYPES)), label: z.string().trim().min(1, "Give the concept a name.").max(200), description: text(2000) }).parse(input);
    const { data, error } = await db.from("nodes").insert({ ...v, origin: "user", embedding: await embedText(`${v.label}. ${v.description ?? ""}`) }).select("id").single();
    if (error) throw new Error(error.code === "23505" ? `“${v.label}” is already in the graph.` : error.message);
    return data as { id: string };
  });
}
export async function updateNode(nodeId: string, input: { type: string; label: string; description: string }) {
  return act(async (db) => {
    const v = z.object({ type: z.enum(keys(NODE_TYPES)), label: z.string().trim().min(1, "Give the concept a name.").max(200), description: text(2000) }).parse(input);
    check(await db.from("nodes").update({ ...v, embedding: await embedText(`${v.label}. ${v.description ?? ""}`) }).eq("id", id.parse(nodeId)));
  });
}
export async function deleteNode(nodeId: string) {
  return act(async (db) => check(await db.from("nodes").delete().eq("id", id.parse(nodeId))));
}

/** Records that you, not the software, say a work influenced a position. */
export async function confirmInfluence(itemId: string, entryId: string, influenced: boolean) {
  return act(async (db) => {
    const key = { source_type: "item", source_id: id.parse(itemId), target_type: "entry", target_id: id.parse(entryId), relation: "influenced" };
    if (influenced) check(await db.from("edges").upsert({ ...key, origin: "user", status: "confirmed" }, { onConflict: "user_id,source_type,source_id,target_type,target_id,relation" }));
    else check(await db.from("edges").delete().match(key));
  });
}

// ───────────── insights ─────────────

export async function respondToInsight(insightId: string, patch: { status?: "active" | "dismissed" | "accepted"; user_response?: string }) {
  return act(async (db) => check(await db.from("insights").update(z.object({ status: z.enum(["active", "dismissed", "accepted"]).optional(), user_response: text(5000).optional() }).parse(patch)).eq("id", id.parse(insightId))));
}

const TYPE_TO_CATEGORY: Record<string, string> = { book: "book", article: "journal", paper: "paper", report: "report" };
/** Adds a recommended work to the library as "want to read". */
export async function addWork(w: { title: string; author?: string | null; year?: string | null; type?: string; insightId?: string; stepId?: string }): Promise<Result<{ id: string }>> {
  return act(async (db) => {
    const year = w.year?.match(/-?\d{1,4}/)?.[0] ?? null;
    const authors = w.author ? w.author.split(/\s*(?:;|&|\band\b)\s*/).filter(Boolean) : [];
    const row = must(await db.from("items").insert({ title: z.string().trim().min(1).max(600).parse(w.title), authors, publication_date: year, publication_year: yearOf(year), category: TYPE_TO_CATEGORY[w.type ?? "book"] ?? "book", status: "want", embedding: await embedText(`${w.title}. ${w.author ?? ""}`) }).select("id").single()) as { id: string };
    if (w.insightId) check(await db.from("insights").update({ status: "accepted" }).eq("id", id.parse(w.insightId)));
    if (w.stepId) check(await db.from("objective_steps").update({ item_id: row.id }).eq("id", id.parse(w.stepId)));
    return row;
  });
}

// ───────────── objectives ─────────────

export async function createObjective(title: string, description: string): Promise<Result<{ id: string }>> {
  return act(async (db) => must(await db.from("objectives").insert({ title: z.string().trim().min(1, "Describe what you want to understand.").max(400).parse(title), description: description.trim() || null }).select("id").single()) as { id: string });
}
export async function deleteObjective(objectiveId: string) {
  return act(async (db) => check(await db.from("objectives").delete().eq("id", id.parse(objectiveId))));
}
export async function addStep(objectiveId: string, s: { kind: string; title: string; author: string }) {
  return act(async (db) => {
    const v = z.object({ kind: z.enum(["book", "article", "paper", "report", "question"]), title: z.string().trim().min(1, "Give the step a title.").max(600), author: text(300) }).parse(s);
    const last = must(await db.from("objective_steps").select("position, stage").eq("objective_id", id.parse(objectiveId)).order("position", { ascending: false }).limit(1)) as { position: number; stage: string | null }[];
    check(await db.from("objective_steps").insert({ ...v, objective_id: objectiveId, position: (last[0]?.position ?? -1) + 1, stage: last[0]?.stage ?? null, origin: "user" }));
  });
}
export async function updateStep(stepId: string, done: boolean) {
  return act(async (db) => check(await db.from("objective_steps").update({ done }).eq("id", id.parse(stepId))));
}
export async function deleteStep(stepId: string) {
  return act(async (db) => check(await db.from("objective_steps").delete().eq("id", id.parse(stepId))));
}

// ───────────── conversations and settings ─────────────

export async function deleteChat(chatId: string) {
  return act(async (db) => check(await db.from("chats").delete().eq("id", id.parse(chatId))));
}
export async function saveSettings(patch: { custom_subjects?: string[]; dashboard_widgets?: { id: string; on: boolean }[] }) {
  return act(async (db) => {
    const v = z.object({ custom_subjects: list(60).optional(), dashboard_widgets: z.array(z.object({ id: z.string().max(40), on: z.boolean() })).max(60).optional() }).parse(patch);
    check(await db.from("user_settings").upsert(patch.custom_subjects ? { custom_subjects: v.custom_subjects } : { dashboard_widgets: v.dashboard_widgets }, { onConflict: "user_id" }));
  });
}
export async function runIndex(rebuild: boolean): Promise<Result<{ indexed: number; remaining: boolean }>> {
  return act(async (db) => {
    if (rebuild) await resetIndex(db);
    return indexPending(db, { deadline: Date.now() + 40_000 });
  });
}
export async function loadDemo() {
  return act(async (db) => insertDemo(db));
}
export async function removeDemo() {
  return act(async (db) => deleteDemo(db));
}
