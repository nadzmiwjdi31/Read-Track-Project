import "server-only";
import type { LinkRow } from "@/components/links";
import { must, type DB } from "./supabase/server";
import type { Edge } from "./types";

type Ref = { type: "item" | "entry" | "node"; id: string };
const short = (s: string) => (s.length > 80 ? `${s.slice(0, 79).trimEnd()}…` : s);

/** Readable names for records on either end of a connection. */
export async function labelRefs(db: DB, refs: Ref[]) {
  const ids = (t: Ref["type"]) => [...new Set(refs.filter((r) => r.type === t).map((r) => r.id))];
  const get = async (table: string, cols: string, list: string[]) => {
    const out: Record<string, string>[] = [];
    for (let i = 0; i < list.length; i += 100) out.push(...(must(await db.from(table).select(cols).in("id", list.slice(i, i + 100))) as unknown as Record<string, string>[]));
    return out;
  };
  const [items, entries, nodes] = await Promise.all([get("items", "id, title", ids("item")), get("entries", "id, title, body", ids("entry")), get("nodes", "id, label", ids("node"))]);
  const m = new Map<string, { label: string; href: string | null; kind: string }>();
  items.forEach((i) => m.set(`item:${i.id}`, { label: i.title, href: `/library/${i.id}`, kind: "Source" }));
  entries.forEach((e) => m.set(`entry:${e.id}`, { label: e.title || short(e.body), href: `/commonplace/${e.id}`, kind: "Note" }));
  nodes.forEach((n) => m.set(`node:${n.id}`, { label: n.label, href: `/graph?focus=${encodeURIComponent(n.label.trim().toLowerCase())}`, kind: "Concept" }));
  return m;
}

export async function linksOf(db: DB, type: "item" | "entry", id: string): Promise<LinkRow[]> {
  const edges = must(await db.from("edges").select("*").neq("status", "rejected").or(`source_id.eq.${id},target_id.eq.${id}`).order("status", { ascending: true }).order("created_at", { ascending: false })) as Edge[];
  const names = await labelRefs(db, edges.flatMap((e): Ref[] => [{ type: e.source_type, id: e.source_id }, { type: e.target_type, id: e.target_id }]));
  return edges.flatMap((e) => {
    const outgoing = e.source_type === type && e.source_id === id;
    const other = names.get(outgoing ? `${e.target_type}:${e.target_id}` : `${e.source_type}:${e.source_id}`);
    return other ? [{ id: e.id, relation: e.relation, outgoing, origin: e.origin, status: e.status, strength: e.strength, rationale: e.rationale, evidence: e.evidence, other }] : [];
  });
}

export async function suggestedLinks(db: DB, limit: number): Promise<LinkRow[]> {
  const edges = must(await db.from("edges").select("*").eq("status", "suggested").order("created_at", { ascending: false }).limit(limit)) as Edge[];
  const names = await labelRefs(db, edges.flatMap((e): Ref[] => [{ type: e.source_type, id: e.source_id }, { type: e.target_type, id: e.target_id }]));
  return edges.flatMap((e) => {
    const self = names.get(`${e.source_type}:${e.source_id}`), other = names.get(`${e.target_type}:${e.target_id}`);
    return self && other ? [{ id: e.id, relation: e.relation, outgoing: true, origin: e.origin, status: e.status, strength: e.strength, rationale: e.rationale, evidence: e.evidence, other, self: self.label }] : [];
  });
}

export async function linkTargets(db: DB, exclude: string) {
  const [items, entries, nodes] = await Promise.all([db.from("items").select("id, title").limit(1000), db.from("entries").select("id, title, body").limit(1000), db.from("nodes").select("id, label").limit(1000)]);
  return [
    ...((items.data ?? []) as { id: string; title: string }[]).map((i) => ({ type: "item" as const, id: i.id, label: i.title })),
    ...((nodes.data ?? []) as { id: string; label: string }[]).map((n) => ({ type: "node" as const, id: n.id, label: n.label })),
    ...((entries.data ?? []) as { id: string; title: string | null; body: string }[]).map((e) => ({ type: "entry" as const, id: e.id, label: e.title || short(e.body) })),
  ].filter((t) => t.id !== exclude);
}
