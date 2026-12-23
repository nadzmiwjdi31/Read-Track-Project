import "server-only";
import type { FeatureExtractionPipeline } from "@huggingface/transformers";
import { EMBEDDING_DIM } from "./constants";
import { fetchAll, must, type DB } from "./supabase/server";

/**
 * Embeddings turn text into vectors for search by meaning.
 * Default: a multilingual model (English, Malay and ~100 others) that runs inside this server,
 * so no text leaves your machine and no key is needed. It is downloaded once, on first use.
 */
const PROVIDER = process.env.EMBEDDING_PROVIDER || "local";
const LOCAL_MODEL = process.env.EMBEDDING_MODEL || "Xenova/multilingual-e5-small";
const REMOTE_MODEL = process.env.EMBEDDING_MODEL || "text-embedding-3-small";

export const embeddingModelName = () => (PROVIDER === "openai" ? REMOTE_MODEL : LOCAL_MODEL);

let pipe: Promise<FeatureExtractionPipeline> | null = null;
function localPipeline() {
  pipe ??= (async () => {
    const { pipeline, env } = await import("@huggingface/transformers");
    if (process.env.EMBEDDING_MODEL_PATH) {
      env.localModelPath = process.env.EMBEDDING_MODEL_PATH;
      env.allowRemoteModels = false;
    }
    if (process.env.EMBEDDING_CACHE_DIR) env.cacheDir = process.env.EMBEDDING_CACHE_DIR;
    const dtype = (process.env.EMBEDDING_DTYPE || "q8") as "q8" | "fp32";
    return (await pipeline("feature-extraction", LOCAL_MODEL, { dtype })) as FeatureExtractionPipeline;
  })().catch((e) => {
    pipe = null; // allow a retry once the network or the path is fixed
    throw e;
  });
  return pipe;
}

export async function embed(texts: string[], role: "query" | "passage"): Promise<number[][]> {
  if (texts.length === 0) return [];
  if (PROVIDER === "openai") {
    const res = await fetch(`${process.env.EMBEDDING_BASE_URL || "https://api.openai.com/v1"}/embeddings`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.EMBEDDING_API_KEY ?? ""}` },
      body: JSON.stringify({ model: REMOTE_MODEL, input: texts, dimensions: EMBEDDING_DIM }),
    });
    if (!res.ok) throw new Error(`Embedding service answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = (await res.json()) as { data: { index: number; embedding: number[] }[] };
    return json.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
  }
  const model = await localPipeline();
  // E5 models are trained with these prefixes and lose accuracy without them.
  const input = /e5/i.test(LOCAL_MODEL) ? texts.map((t) => `${role}: ${t}`) : texts;
  const out = await model(input, { pooling: "mean", normalize: true });
  const vectors = out.tolist() as number[][];
  if (vectors[0].length !== EMBEDDING_DIM) {
    throw new Error(`${LOCAL_MODEL} produces ${vectors[0].length}-dimensional vectors; the database expects ${EMBEDDING_DIM}.`);
  }
  return vectors;
}

export const toVec = (v: number[]) => `[${v.map((x) => x.toFixed(6)).join(",")}]`;

/** Search must keep working when the embedding model is unavailable, so this returns null instead of throwing. */
export async function embedQuery(text: string): Promise<string | null> {
  try {
    return toVec((await embed([text.slice(0, 2000)], "query"))[0]);
  } catch (e) {
    console.warn("Embedding unavailable, falling back to keyword search:", (e as Error).message);
    return null;
  }
}

/** Best-effort vector for a single short record. The indexer picks up anything left null. */
export async function embedText(text: string): Promise<string | null> {
  if (!text.trim()) return null;
  try {
    return toVec((await embed([text.slice(0, 4000)], "passage"))[0]);
  } catch {
    return null;
  }
}

export const itemText = (i: { title: string; authors: string[]; subject?: string | null; tags?: string[]; main_arguments?: string | null; notes?: string | null }) =>
  [i.title, i.authors.join(", "), i.subject, (i.tags ?? []).join(", "), i.main_arguments, i.notes].filter(Boolean).join(". ");
export const entryText = (e: { title?: string | null; body: string; topic?: string | null; open_questions?: string | null }) =>
  [e.title, e.topic, e.body, e.open_questions].filter(Boolean).join(". ");

export async function pendingCounts(db: DB) {
  const count = async (t: string) => {
    const { count: n } = await db.from(t).select("id", { count: "exact", head: true }).is("embedding", null);
    return n ?? 0;
  };
  const [chunks, entries, items, nodes] = await Promise.all(["chunks", "entries", "items", "nodes"].map(count));
  return { chunks, entries, items, nodes, total: chunks + entries + items + nodes };
}

const BATCH = 32;

/** Embeds everything that has no vector yet, stopping at the deadline. Safe to call repeatedly. */
export async function indexPending(db: DB, opts: { itemId?: string; deadline: number }): Promise<{ indexed: number; remaining: boolean }> {
  let indexed = 0;
  const run = async (table: string, cols: string, text: (r: never) => string) => {
    for (;;) {
      if (Date.now() > opts.deadline) return false;
      let q = db.from(table).select(cols).is("embedding", null).limit(BATCH);
      if (opts.itemId) q = q.eq(table === "chunks" ? "item_id" : "id", opts.itemId);
      const rows = must(await q) as unknown as { id: string }[];
      if (rows.length === 0) return true;
      const vecs = await embed(rows.map((r) => text(r as never) || " "), "passage");
      const results = await Promise.all(rows.map((r, i) => db.from(table).update({ embedding: toVec(vecs[i]) }).eq("id", r.id)));
      results.forEach((r) => { if (r.error) throw new Error(r.error.message); });
      indexed += rows.length;
    }
  };
  const done: boolean[] = [];
  done.push(await run("chunks", "id, content", (r: { content: string }) => r.content));
  done.push(await run("items", "id, title, authors, subject, tags, main_arguments, notes", itemText));
  if (!opts.itemId) {
    done.push(await run("entries", "id, title, body, topic, open_questions", entryText));
    done.push(await run("nodes", "id, label, description", (r: { label: string; description: string | null }) => `${r.label}. ${r.description ?? ""}`));
  }
  if (indexed > 0) await db.from("user_settings").upsert({ embedding_model: embeddingModelName() }, { onConflict: "user_id" });
  return { indexed, remaining: done.includes(false) };
}

/** Clears every stored vector so the library can be re-indexed with a different model. */
export async function resetIndex(db: DB) {
  for (const t of ["chunks", "items", "entries", "nodes"]) {
    const ids = await fetchAll<{ id: string }>((a, b) => db.from(t).select("id").not("embedding", "is", null).order("id").range(a, b));
    for (let i = 0; i < ids.length; i += 200) {
      must({ ...(await db.from(t).update({ embedding: null }).in("id", ids.slice(i, i + 200).map((r) => r.id))), data: true });
    }
  }
}
