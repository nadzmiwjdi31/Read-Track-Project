import type { Metadata } from "next";
import Link from "next/link";
import { CATEGORIES, ENTRY_KINDS, NODE_TYPES, type Category, type EntryKind, type NodeType } from "@/lib/constants";
import { getSettings, one, type SP } from "@/lib/data";
import { search } from "@/lib/search";
import { requirePage } from "@/lib/supabase/server";
import type { SearchHit } from "@/lib/types";
import { DemoTag, Empty, Notice, PageHeader, evidencePlace, fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Search" };

const SCOPES: Record<string, { label: string; kinds: string[] }> = { all: { label: "Everything", kinds: ["item", "chunk", "entry", "node"] }, text: { label: "Text of documents", kinds: ["chunk"] }, notes: { label: "Notes and quotations", kinds: ["entry"] }, works: { label: "Works", kinds: ["item"] }, ideas: { label: "Concepts and people", kinds: ["node"] } };
const STOP = new Set("the and for with what have has that this from about into over between find everything read all any are was were how why who which when does did of in on to is it my i ive a an s".split(" "));

export default async function SearchPage({ searchParams }: { searchParams: SP }) {
  const { db } = await requirePage();
  const sp = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, one(v)]));
  const q = (sp.q ?? "").trim(), scope = SCOPES[sp.in] ? sp.in : "all";
  const day = (s: string | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
  const [{ subjects }, authors, res] = await Promise.all([
    getSettings(db), db.from("items").select("authors").limit(1000),
    q ? search(db, { q, kinds: SCOPES[scope].kinds, subject: sp.subject, author: sp.author, category: sp.category in CATEGORIES ? sp.category : undefined, from: day(sp.from), to: day(sp.to), limit: 60 }) : null,
  ]);
  const names = [...new Set((authors.data ?? []).flatMap((a) => a.authors as string[]))].sort();
  const groups = res ? group(res.hits) : [];
  const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w));

  return (
    <>
      <PageHeader title="Search" />
      <form className="mb-8 space-y-3">
        <div className="flex gap-2"><input name="q" type="search" defaultValue={q} autoFocus required aria-label="Search" placeholder="Ask in your own words, such as: religion and democracy in Southeast Asia" className="field py-2.5 font-serif text-lg" /><button className="btn btn-primary px-5">Search</button></div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select name="in" defaultValue={scope} aria-label="Search in" className="field w-auto py-1.5 text-sm">{Object.entries(SCOPES).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</select>
          <select name="subject" defaultValue={sp.subject ?? ""} aria-label="Subject" className="field w-auto max-w-56 py-1.5 text-sm"><option value="">All subjects</option>{subjects.map((s) => <option key={s}>{s}</option>)}</select>
          <select name="author" defaultValue={sp.author ?? ""} aria-label="Author" className="field w-auto max-w-56 py-1.5 text-sm"><option value="">All authors</option>{names.map((s) => <option key={s}>{s}</option>)}</select>
          <select name="category" defaultValue={sp.category ?? ""} aria-label="Type" className="field w-auto py-1.5 text-sm"><option value="">All types</option>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <label className="flex items-center gap-2 text-ink-2">From <input name="from" type="date" defaultValue={sp.from} className="field w-auto py-1 text-sm" /></label><label className="flex items-center gap-2 text-ink-2">to <input name="to" type="date" defaultValue={sp.to} className="field w-auto py-1 text-sm" /></label>
        </div>
      </form>
      {res && !res.semantic && <div className="mb-6"><Notice>Search by meaning is unavailable at the moment, so these results match words only. Settings shows the state of the index.</Notice></div>}
      {!q ? <p className="max-w-[64ch] text-ink-2">Search looks through the text of your documents, your quotations and notes, your list of works and the ideas in your graph. It matches meaning as well as words, so a full question works. Dates filter notes by their own date and works by when you added them.</p>
        : groups.length === 0 ? <Empty>Nothing in your records matches “{q}”. Try fewer filters or different words.</Empty>
        : <ol className="divide-y divide-line border-y border-line">{groups.map((g) => <li key={g[0].ref_id} className="py-5"><Hit hits={g} words={words} /></li>)}</ol>}
    </>
  );
}

/** Several passages from the same work are shown together under its title. */
function group(hits: SearchHit[]) {
  const out: SearchHit[][] = [], at = new Map<string, SearchHit[]>();
  for (const h of hits) {
    const k = h.ref_type === "chunk" || h.ref_type === "item" ? `i:${h.item_id}` : h.ref_id;
    const g = at.get(k);
    if (g) { if (g.length < 4) g.push(h); } else { const n = [h]; at.set(k, n); out.push(n); }
  }
  return out;
}

function Hit({ hits, words }: { hits: SearchHit[]; words: string[] }) {
  const h = hits[0];
  const passages = hits.filter((x) => x.ref_type === "chunk");
  if (h.ref_type === "node") return <><p className="text-sm text-ink-2">{NODE_TYPES[h.category as NodeType] ?? "Concept"} {h.is_demo && <DemoTag />}</p><Link href={`/graph?focus=${encodeURIComponent(h.title!.trim().toLowerCase())}`} className="font-serif text-xl font-medium hover:underline">{h.title}</Link><p className="mt-1 max-w-[72ch]">{h.body}</p></>;
  if (h.ref_type === "entry") {
    const quoted = h.entry_kind === "quotation" || h.entry_kind === "passage";
    return <><p className="flex flex-wrap items-center gap-3 text-sm text-ink-2">{ENTRY_KINDS[h.entry_kind as EntryKind]}<span>{fmtDate(h.dated)}</span>{h.is_demo && <DemoTag />}</p><Link href={`/commonplace/${h.ref_id}`} className="group block">{h.title && <span className="font-serif text-xl font-medium group-hover:underline">{h.title}</span>}<p className={`mt-1 max-w-[72ch] ${quoted ? "quote" : ""}`}><Snippet text={h.body} words={words} /></p></Link></>;
  }
  const own = hits.find((x) => x.ref_type === "item" && x.body);
  return (
    <>
      <p className="flex flex-wrap items-center gap-3 text-sm text-ink-2">{CATEGORIES[h.category as Category]}{h.subject && <span>{h.subject}</span>}{h.is_demo && <DemoTag />}</p>
      <Link href={`/library/${h.item_id}`} className="font-serif text-xl font-medium hover:underline">{h.title}</Link>{h.authors?.length ? <span className="ml-2 text-ink-2">{h.authors.join(", ")}</span> : null}
      {own && <p className="mt-1 max-w-[72ch] text-ink-2">Your notes: <Snippet text={own.body} words={words} /></p>}
      {passages.length > 0 && <ul className="mt-2 space-y-2.5">{passages.map((p) => <li key={p.ref_id} className="grid gap-x-4 sm:grid-cols-[92px_1fr]"><Link href={`/library/${p.item_id}?tab=text&passage=${p.ref_id}`} className="link self-start text-sm text-ink-2">{evidencePlace({ page: p.page, locator: p.locator, date: null }) || "Passage"}</Link><p className="max-w-[68ch] font-serif text-lg leading-snug"><Snippet text={p.body} words={words} /></p></li>)}</ul>}
    </>
  );
}

function Snippet({ text, words }: { text: string; words: string[] }) {
  // Whole words only, allowing for simple endings: "govern" marks "governed" but not "misgovern".
  const re = words.length ? new RegExp(`(?<![\\p{L}\\p{N}])((?:${words.map((w) => w.slice(0, Math.max(4, w.length - 2))).join("|")})[\\p{L}]{0,5})(?![\\p{L}\\p{N}])`, "giu") : null;
  const first = re ? Math.max(0, text.search(re)) : 0;
  const start = first > 130 ? text.indexOf(" ", first - 110) + 1 : 0;
  const cut = text.slice(start, start + 340);
  const parts = re ? cut.split(re) : [cut];
  return <>{start > 0 && "… "}{parts.map((p, i) => (i % 2 ? <mark key={i} className="rounded-[2px] bg-wash px-0.5 text-ink">{p}</mark> : p))}{start + 340 < text.length && " …"}</>;
}
