import type { Meta } from "./extract";
import type { Verification } from "./types";

/** Lookups in two free public catalogues: Open Library (books) and Crossref (journal articles, papers, chapters). */

async function getJson(url: string): Promise<unknown> {
  const ask = () => fetch(url, { signal: AbortSignal.timeout(9000), headers: { accept: "application/json" } });
  // Open Library drops connections now and then; a second attempt usually succeeds.
  const res = await ask().catch(ask);
  if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
  return res.json();
}

export type CatalogueHit = Meta & { source: "Open Library" | "Crossref"; url: string; cover?: string };

export const norm = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Share of the shorter title's words that also appear in the other. Subtitles are often missing on one side. */
export function titleMatch(a: string, b: string) {
  const [x, y] = [norm(a).split(" "), norm(b).split(" ")].sort((p, q) => p.length - q.length);
  const set = new Set(y);
  return x.filter((w) => set.has(w)).length / Math.max(1, x.length);
}

type OLDoc = { key: string; title: string; author_name?: string[]; first_publish_year?: number; publisher?: string[]; isbn?: string[]; cover_i?: number };
export async function openLibrary(q: { title?: string; author?: string; isbn?: string }): Promise<CatalogueHit[]> {
  const p = new URLSearchParams({ limit: "5", fields: "key,title,author_name,first_publish_year,publisher,isbn,cover_i" });
  if (q.isbn) p.set("isbn", q.isbn);
  else { if (q.title) p.set("title", q.title); if (q.author) p.set("author", q.author); }
  const j = (await getJson(`https://openlibrary.org/search.json?${p}`)) as { docs?: OLDoc[] };
  return (j.docs ?? []).map((d) => ({
    source: "Open Library", url: `https://openlibrary.org${d.key}`, title: d.title, authors: d.author_name ?? [],
    publication_date: d.first_publish_year ? String(d.first_publish_year) : undefined, publisher: d.publisher?.[0], isbn: q.isbn ?? d.isbn?.[0],
    cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : undefined,
  }));
}

type CRWork = { DOI: string; URL: string; title?: string[]; author?: { given?: string; family?: string; name?: string }[]; "container-title"?: string[]; publisher?: string; issued?: { "date-parts"?: (number | null)[][] } };
const fromCrossref = (w: CRWork): CatalogueHit => ({
  source: "Crossref", url: w.URL, title: w.title?.[0], doi: w.DOI, publisher: w["container-title"]?.[0] ?? w.publisher,
  authors: (w.author ?? []).map((a) => a.name ?? [a.given, a.family].filter(Boolean).join(" ")),
  publication_date: w.issued?.["date-parts"]?.[0]?.filter(Boolean).map((n, i) => String(n).padStart(i ? 2 : 4, "0")).join("-") || undefined,
});
export async function crossref(q: { doi?: string; title?: string; author?: string }): Promise<CatalogueHit[]> {
  if (q.doi) {
    const j = (await getJson(`https://api.crossref.org/works/${encodeURIComponent(q.doi)}`)) as { message: CRWork };
    return [fromCrossref(j.message)];
  }
  const p = new URLSearchParams({ rows: "5", "query.bibliographic": [q.title, q.author].filter(Boolean).join(" ") });
  const j = (await getJson(`https://api.crossref.org/works?${p}`)) as { message: { items: CRWork[] } };
  return j.message.items.map(fromCrossref).filter((h) => h.title);
}

/**
 * Checks that a work proposed by the language model exists. A model can invent plausible titles,
 * so the interface shows this result next to every proposal.
 */
export async function verifyWork(w: { kind: string; title: string; author: string | null }): Promise<Verification> {
  const surname = w.author ? norm(w.author.split(/,|&|\band\b/)[0]).split(" ").pop() ?? "" : "";
  const good = (h: CatalogueHit) => titleMatch(w.title, h.title ?? "") >= 0.8 && (!surname || norm((h.authors ?? []).join(" ")).includes(surname));
  const main = w.title.split(":")[0];
  const sources = w.kind === "book"
    ? [() => openLibrary({ title: main, author: w.author ?? undefined }), () => crossref({ title: w.title, author: w.author ?? undefined })]
    : [() => crossref({ title: w.title, author: w.author ?? undefined }), () => openLibrary({ title: main, author: w.author ?? undefined })];
  let reached = false;
  for (const find of sources) {
    try {
      const hits = await find();
      reached = true;
      const hit = hits.find(good);
      if (hit) return { status: "found", source: hit.source, url: hit.url, matched: [hit.title, hit.authors?.[0], hit.publication_date?.slice(0, 4)].filter(Boolean).join(", ") };
    } catch { /* try the other catalogue */ }
  }
  return { status: reached ? "not_found" : "unchecked" };
}
