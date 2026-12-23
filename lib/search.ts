import "server-only";
import { embedQuery, embeddingModelName } from "./embed";
import { must, type DB } from "./supabase/server";
import type { SearchHit } from "./types";

export type SearchOptions = {
  q: string; kinds?: string[]; subject?: string; author?: string; category?: string; from?: string; to?: string; itemId?: string; limit?: number;
  /** Skip the relevance cut-off and return the best matches however weak. */
  keepAll?: boolean;
};

export async function search(db: DB, o: SearchOptions): Promise<{ hits: SearchHit[]; semantic: boolean }> {
  const qvec = await embedQuery(o.q);
  const hits = must(await db.rpc("search_knowledge", {
    q: o.q, qvec, kinds: o.kinds ?? ["item", "chunk", "entry", "node"], f_subject: o.subject || null, f_author: o.author || null, f_category: o.category || null,
    f_from: o.from || null, f_to: o.to || null, f_item: o.itemId || null, max_results: o.limit ?? 40,
  })) as SearchHit[];
  return { hits: o.keepAll ? hits : relevant(hits, qvec !== null), semantic: qvec !== null };
}

/** Below this similarity two texts have nothing to do with each other. E5 models score everything high, so theirs is higher. */
const FLOOR = /e5/i.test(embeddingModelName()) ? 0.78 : 0.2;

/**
 * A vector search always returns something, even for a question the library says nothing about.
 * Keep records that are close in meaning, both in themselves and compared with the best match,
 * and records that contain a good share of the words asked for.
 */
export function relevant(hits: SearchHit[], semantic = true, floor = FLOOR) {
  if (!semantic) return hits.filter((h) => (h.keyword ?? 0) > 0);
  const top = Math.max(0, ...hits.map((h) => h.similarity ?? 0));
  return hits.filter((h) => (h.keyword ?? 0) >= 0.5 || ((h.similarity ?? 0) >= floor && (h.similarity ?? 0) >= top * 0.5));
}
