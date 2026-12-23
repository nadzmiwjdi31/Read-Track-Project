import { SOURCE_CLASS, type Category } from "./constants";
import type { EntryWithItem, Item } from "./types";

export type Count = { label: string; n: number };
export function tally(values: (string | null | undefined)[]): Count[] {
  const m = new Map<string, Count>();
  for (const v of values) {
    const label = v?.trim();
    if (!label) continue;
    const k = label.toLowerCase();
    const c = m.get(k) ?? { label, n: 0 };
    c.n++;
    m.set(k, c);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
}

export const isoDay = (d = new Date()) => d.toISOString().slice(0, 10);
export const daysAgo = (n: number, from = new Date()) => isoDay(new Date(from.getTime() - n * 86_400_000));
export function lastMonths(n: number, from = new Date()): string[] {
  return Array.from({ length: n }, (_, i) => isoDay(new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() - (n - 1 - i), 1))).slice(0, 7));
}
export const monthLabel = (ym: string, long = false) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: long ? "long" : "short", year: long ? "numeric" : undefined, timeZone: "UTC" });

/** When a theme was active, from dated entries and from when tagged sources were added. */
export function themes(items: Item[], entries: EntryWithItem[]) {
  const m = new Map<string, { label: string; n: number; months: Set<string>; first: string; last: string }>();
  const hit = (label: string, date: string) => {
    const k = label.trim().toLowerCase();
    if (!k) return;
    const t = m.get(k) ?? { label: label.trim(), n: 0, months: new Set<string>(), first: date, last: date };
    t.n++; t.months.add(date.slice(0, 7));
    if (date < t.first) t.first = date;
    if (date > t.last) t.last = date;
    m.set(k, t);
  };
  for (const e of entries) for (const t of new Map([e.topic ?? "", ...e.tags].map((s) => [s.trim().toLowerCase(), s])).values()) hit(t, e.entry_date);
  for (const i of items) for (const t of i.tags) hit(t, i.created_at.slice(0, 10));
  return [...m.values()].map((t) => ({ ...t, months: t.months.size })).sort((a, b) => b.n - a.n);
}
/** Sustained: present in at least three different months. Emerging: first appeared in the last 60 days, at least twice. */
export const sustained = (t: ReturnType<typeof themes>) => t.filter((x) => x.months >= 3).sort((a, b) => b.months - a.months || b.n - a.n);
export const emerging = (t: ReturnType<typeof themes>, now = new Date()) => t.filter((x) => x.first >= daysAgo(60, now) && x.n >= 2);

export const readingCounts = (items: Item[]) => {
  const count = (f: (i: Item) => boolean) => items.filter(f).length;
  const inCat = (...c: Category[]) => count((i) => c.includes(i.category));
  return {
    booksRead: count((i) => i.category === "book" && i.status === "completed"),
    reading: count((i) => i.status === "reading"),
    articles: inCat("journal", "news", "online", "essay"),
    papers: inCat("paper"),
    total: items.length,
  };
};

export const sourceClasses = (items: Item[]) => tally(items.map((i) => SOURCE_CLASS[i.category]));
export const authorKey = (a: string) => a.trim().toLowerCase();

/** "3 March 2026". Used in labels that are stored, so it does not depend on the viewer's settings. */
export const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
