import "server-only";
import { loadEntries, loadItems } from "./ai/corpus";
import { buildGraph } from "./graph";
import { fetchAll, type DB } from "./supabase/server";
import type { Edge, GraphNodeRow } from "./types";

export async function loadGraph(db: DB) {
  const [items, entries, nodes, edges] = await Promise.all([
    loadItems(db), loadEntries(db),
    fetchAll<GraphNodeRow>((a, b) => db.from("nodes").select("id, type, label, description, origin, is_demo").order("id").range(a, b)),
    fetchAll<Edge>((a, b) => db.from("edges").select("*").neq("status", "rejected").order("id").range(a, b)),
  ]);
  return { graph: buildGraph(items, entries, nodes, edges), items, entries, edges };
}
