import { describe, expect, it } from "vitest";
import { RefBook, quoteAppears } from "@/lib/ai/refs";
import { titleMatch } from "@/lib/catalogue";
import { buildGraph, findPath, indirect } from "@/lib/graph";
import { emerging, lastMonths, sustained, themes } from "@/lib/stats";
import { resolveWidgets } from "@/lib/widgets";
import type { Edge, EntryWithItem, Item } from "@/lib/types";

const item = (id: string, o: Partial<Item> = {}) => ({ id, title: id, authors: [], tags: [], subject: null, category: "book", created_at: "2026-01-01T00:00:00Z", main_arguments: null, notes: null, is_demo: false, ...o }) as unknown as Item;
const entry = (id: string, o: Partial<EntryWithItem> = {}) => ({ id, kind: "opinion", title: id, body: id, topic: null, tags: [], item_id: null, item: null, entry_date: "2026-01-01", is_demo: false, ...o }) as unknown as EntryWithItem;
const edge = (o: Partial<Edge>) => ({ id: "x", source_type: "item", source_id: "a", target_type: "item", target_id: "b", relation: "disputes", origin: "ai", status: "suggested", evidence: [], ...o }) as Edge;

describe("evidence checking", () => {
  const text = "It is much safer to be feared than loved, when, of the two, either must be dispensed with.\nMen are ungrateful.";
  it("accepts exact words despite typography", () => {
    expect(quoteAppears("much safer to be feared  than loved", text)).toBe(true);
    expect(quoteAppears("“It is much safer to be feared than loved … dispensed with.”", text)).toBe(true);
  });
  it("rejects paraphrase, reordering and fragments", () => {
    expect(quoteAppears("it is better to be feared than loved", text)).toBe(false);
    expect(quoteAppears("dispensed with … much safer to be feared", text)).toBe(false);
    expect(quoteAppears("men", text)).toBe(false);
    expect(quoteAppears("", text)).toBe(false);
  });
  it("drops citations to unknown labels or absent quotations", () => {
    const b = new RefBook();
    const a = b.add("E", { type: "entry", id: "1", item_id: null, label: "Fear", date: "2026-01-01", page: null, locator: null, text });
    const got = b.resolve([{ ref: a, quote: "Men are ungrateful" }, { ref: "E99", quote: "Men are ungrateful" }, { ref: a, quote: "Men are grateful indeed" }]);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ id: "1", quote: "Men are ungrateful" });
    expect(got[0]).not.toHaveProperty("text");
  });
});

describe("graph", () => {
  const items = [item("a", { authors: ["Plato"], tags: ["Authority"] }), item("b", { authors: ["Machiavelli"], tags: ["authority "] })];
  it("merges tags and authors by name and links them as recorded", () => {
    const g = buildGraph(items, [entry("e", { topic: "AUTHORITY", item_id: "a" })], [], []);
    const hub = g.nodes.find((n) => n.key === "t:authority")!;
    expect(hub.degree).toBe(3);
    expect(g.links.every((l) => l.basis === "recorded")).toBe(true);
    expect(findPath(g, "t:plato", "t:machiavelli")).toEqual(["t:plato", "i:a", "t:authority", "i:b", "t:machiavelli"]);
    expect(indirect(g, "i:a").some((x) => x.key === "i:b")).toBe(true);
  });
  it("keeps inference visible, hides rejected links and skips missing ends", () => {
    const g = buildGraph(items, [], [], [edge({ id: "1" }), edge({ id: "2", status: "confirmed", relation: "r2" }), edge({ id: "3", status: "rejected", relation: "r3" }), edge({ id: "4", target_id: "gone" })]);
    const own = g.links.filter((l) => l.edgeId);
    expect(own.map((l) => [l.id, l.basis, l.origin])).toEqual([["1", "inferred", "ai"], ["2", "confirmed", "ai"]]);
  });
});

describe("themes and settings", () => {
  const now = new Date("2026-06-15T00:00:00Z");
  it("separates sustained from emerging interests", () => {
    const e = [entry("1", { topic: "Law", entry_date: "2026-01-02" }), entry("2", { topic: "law", entry_date: "2026-02-02" }), entry("3", { topic: "Law", entry_date: "2026-05-02" }), entry("4", { topic: "Ports", entry_date: "2026-05-20" }), entry("5", { topic: "Ports", entry_date: "2026-06-01" })];
    const t = themes([], e);
    expect(sustained(t).map((x) => x.months)).toEqual([3]);
    expect(emerging(t, now).map((x) => x.first)).toEqual(["2026-05-20"]);
  });
  it("lists months across a year boundary", () => expect(lastMonths(3, new Date("2026-01-31T00:00:00Z"))).toEqual(["2025-11", "2025-12", "2026-01"]));
  it("keeps a saved layout and appends new widgets", () => {
    const r = resolveWidgets([{ id: "questions", on: false }, { id: "retired", on: true }]);
    expect(r[0]).toEqual({ id: "questions", on: false });
    expect(r.some((w) => (w.id as string) === "retired")).toBe(false);
    expect(r).toHaveLength(16);
  });
  it("matches titles with and without subtitles", () => {
    expect(titleMatch("Seeing Like a State", "Seeing Like a State: How Certain Schemes Have Failed")).toBe(1);
    expect(titleMatch("The Weak State", "Strong Societies and Weak States")).toBeLessThan(0.8);
  });
});
