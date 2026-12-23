import type { Edge, EntryWithItem, GraphNodeRow, Item } from "./types";
import { ENTRY_KINDS } from "./constants";

export type GKind = "source" | "person" | "concept" | "theory" | "event" | "personal" | "quotation";
export type GNode = {
  key: string; kind: GKind; label: string; sub: string; href: string | null; ref: { type: "item" | "entry" | "node"; id: string } | null;
  subject: string | null; authors: string[]; description: string | null; degree: number; demo: boolean;
};
/** recorded: follows from what you entered. confirmed: drawn or accepted by you. inferred: suggested by AI, not yet reviewed. */
export type GLink = {
  id: string; source: string; target: string; relation: string; basis: "recorded" | "confirmed" | "inferred"; origin: "record" | "user" | "ai";
  edgeId: string | null; strength: string | null; rationale: string | null; evidence: Edge["evidence"];
};
export type Graph = { nodes: GNode[]; links: GLink[] };

const key = (s: string) => s.trim().toLowerCase();
const short = (s: string, n = 70) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/**
 * Builds the graph from stored records. Authorship, tags, topics and an entry's source are
 * facts already in the database and become "recorded" links; everything else comes from the edges table.
 */
export function buildGraph(items: Item[], entries: EntryWithItem[], nodes: GraphNodeRow[], edges: Edge[]): Graph {
  const N = new Map<string, GNode>();
  const L = new Map<string, GLink>();
  const byRef = new Map<string, string>(); // "node:<uuid>" → graph key
  const put = (n: Omit<GNode, "degree">) => { if (!N.has(n.key)) N.set(n.key, { ...n, degree: 0 }); return n.key; };
  const link = (l: GLink) => { if (l.source !== l.target && !L.has(l.id)) L.set(l.id, l); };
  const recorded = (a: string, b: string, relation: string) =>
    link({ id: `r|${a}|${b}|${relation}`, source: a, target: b, relation, basis: "recorded", origin: "record", edgeId: null, strength: null, rationale: null, evidence: [] });

  // Stored concepts first, so an author or tag with the same name joins the existing node.
  for (const n of nodes) {
    const k = `t:${key(n.label)}`;
    put({ key: k, kind: n.type, label: n.label, sub: "", href: null, ref: { type: "node", id: n.id }, subject: null, authors: [], description: n.description, demo: n.is_demo });
    byRef.set(`node:${n.id}`, k);
  }
  const term = (label: string, kind: "person" | "concept", demo: boolean) =>
    put({ key: `t:${key(label)}`, kind, label: label.trim(), sub: "", href: null, ref: null, subject: null, authors: [], description: null, demo });

  for (const i of items) {
    const k = put({ key: `i:${i.id}`, kind: "source", label: i.title, sub: i.authors.join(", "), href: `/library/${i.id}`, ref: { type: "item", id: i.id }, subject: i.subject, authors: i.authors, description: i.main_arguments ?? i.notes, demo: i.is_demo });
    byRef.set(`item:${i.id}`, k);
    for (const a of i.authors) recorded(k, term(a, "person", i.is_demo), "is by");
    for (const t of i.tags) recorded(k, term(t, "concept", i.is_demo), "is tagged with");
  }
  for (const e of entries) {
    const quoted = e.kind === "quotation" || e.kind === "passage";
    const k = put({
      key: `e:${e.id}`, kind: quoted ? "quotation" : "personal", label: e.title || short(e.body), sub: `${ENTRY_KINDS[e.kind]}, ${e.entry_date}`, href: `/commonplace/${e.id}`,
      ref: { type: "entry", id: e.id }, subject: items.find((i) => i.id === e.item_id)?.subject ?? null, authors: e.item?.authors ?? [], description: e.body, demo: e.is_demo,
    });
    byRef.set(`entry:${e.id}`, k);
    if (e.item_id && byRef.has(`item:${e.item_id}`)) recorded(k, byRef.get(`item:${e.item_id}`)!, quoted ? "is quoted from" : "was written about");
    for (const t of new Set([e.topic, ...e.tags].filter((t): t is string => Boolean(t)).map((t) => t.trim()))) recorded(k, term(t, "concept", e.is_demo), "is about");
  }
  for (const e of edges) {
    if (e.status === "rejected") continue;
    const a = byRef.get(`${e.source_type}:${e.source_id}`), b = byRef.get(`${e.target_type}:${e.target_id}`);
    if (!a || !b) continue;
    link({ id: e.id, source: a, target: b, relation: e.relation, basis: e.status === "suggested" ? "inferred" : "confirmed", origin: e.origin, edgeId: e.id, strength: e.strength, rationale: e.rationale, evidence: e.evidence });
  }
  const graph = { nodes: [...N.values()], links: [...L.values()] };
  countDegrees(graph);
  return graph;
}

function countDegrees(g: Graph) {
  const nb = neighbours(g);
  for (const n of g.nodes) n.degree = nb.get(n.key)?.size ?? 0;
}

export function neighbours(g: Graph): Map<string, Map<string, GLink[]>> {
  const m = new Map<string, Map<string, GLink[]>>(g.nodes.map((n) => [n.key, new Map()]));
  for (const l of g.links) {
    for (const [a, b] of [[l.source, l.target], [l.target, l.source]]) {
      const row = m.get(a);
      if (!row || !m.has(b)) continue;
      row.set(b, [...(row.get(b) ?? []), l]);
    }
  }
  return m;
}

/** Shortest chain between two nodes, or null. */
export function findPath(g: Graph, from: string, to: string): string[] | null {
  const nb = neighbours(g);
  const prev = new Map<string, string | null>([[from, null]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur === to) {
      const path: string[] = [];
      for (let k: string | null = to; k; k = prev.get(k) ?? null) path.unshift(k);
      return path;
    }
    for (const n of nb.get(cur)?.keys() ?? []) if (!prev.has(n)) { prev.set(n, cur); queue.push(n); }
  }
  return null;
}

/** Nodes two steps away with no direct link, ranked by how many separate routes lead there. */
export function indirect(g: Graph, from: string, limit = 8) {
  const nb = neighbours(g);
  const direct = nb.get(from) ?? new Map();
  const via = new Map<string, string[]>();
  for (const mid of direct.keys()) for (const far of nb.get(mid)?.keys() ?? []) {
    if (far !== from && !direct.has(far)) via.set(far, [...(via.get(far) ?? []), mid]);
  }
  return [...via].sort((a, b) => b[1].length - a[1].length).slice(0, limit).map(([k, mids]) => ({ key: k, via: mids }));
}
