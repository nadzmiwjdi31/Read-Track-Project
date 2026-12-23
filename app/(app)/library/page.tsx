import type { Metadata } from "next";
import Link from "next/link";
import { CATEGORIES, STATUSES, type Category, type Status } from "@/lib/constants";
import { loadItems } from "@/lib/ai/corpus";
import { getSettings, one, withParams, type SP } from "@/lib/data";
import { requirePage } from "@/lib/supabase/server";
import { tally } from "@/lib/stats";
import type { Item } from "@/lib/types";
import { Cover, DemoTag, Empty, PageHeader, Progress, Rating, Tabs, fmtDate, fmtYear, plural } from "@/components/ui";
import { Filters } from "@/components/filters";
import { DemoButton } from "@/components/demo-button";

export const metadata: Metadata = { title: "Library" };

const VIEWS = { covers: "Covers", table: "Table", timeline: "Timeline", subjects: "By subject", authors: "By author" } as const;
type View = keyof typeof VIEWS;
const SORTS: Record<string, { label: string; fn: (a: Item, b: Item) => number }> = {
  added: { label: "Newest first", fn: (a, b) => b.created_at.localeCompare(a.created_at) },
  title: { label: "Title", fn: (a, b) => a.title.localeCompare(b.title) },
  author: { label: "Author", fn: (a, b) => (a.authors[0] ?? "\uffff").localeCompare(b.authors[0] ?? "\uffff") },
  published: { label: "Publication date", fn: (a, b) => (a.publication_year ?? 9999) - (b.publication_year ?? 9999) },
  rating: { label: "Rating", fn: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) },
};

export default async function Library({ searchParams }: { searchParams: SP }) {
  const { db } = await requirePage();
  const sp = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, one(v)]));
  const [all, settings] = await Promise.all([loadItems(db), getSettings(db)]);
  const view: View = sp.view in VIEWS ? (sp.view as View) : "covers";
  const q = sp.q?.toLowerCase();
  const items = all.filter((i) =>
    (!q || [i.title, i.publisher, ...i.authors, ...i.tags].some((s) => s?.toLowerCase().includes(q))) &&
    (!sp.category || i.category === sp.category) && (!sp.status || i.status === sp.status) && (!sp.subject || i.subject === sp.subject) &&
    (!sp.author || i.authors.includes(sp.author)) && (!sp.tag || i.tags.some((t) => t.toLowerCase() === sp.tag.toLowerCase())),
  ).sort((SORTS[sp.sort] ?? SORTS.added).fn);

  const subjects = [...new Set([...settings.subjects, ...all.map((i) => i.subject).filter((s): s is string => Boolean(s))])].filter((s) => all.some((i) => i.subject === s));
  const opt = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));

  return (
    <>
      <PageHeader title="Library" intro={all.length ? `${plural(items.length, "work")}${items.length !== all.length ? ` of ${all.length}` : ""}.` : undefined}>
        <Link href="/library/new" className="btn btn-primary">Add to library</Link>
      </PageHeader>

      {all.length === 0 ? (
        <Empty action={<><Link href="/library/new" className="btn btn-primary">Add your first source</Link><Link href="/library/new?tab=files" className="btn btn-plain">Import a folder of files</Link><DemoButton /></>}>
          <p>Your library is empty. Add a book by hand, paste a link to an article, or import a whole folder of PDFs and e-books at once. You can also load a labelled demonstration library to see how everything fits together, and remove it later in one step.</p>
        </Empty>
      ) : (
        <>
          <Tabs current={view} tabs={(Object.keys(VIEWS) as View[]).map((v) => ({ id: v, label: VIEWS[v], href: withParams("/library", sp, { view: v === "covers" ? "" : v }) }))} />
          <Filters search="Filter by title, author or tag" defs={[
            { name: "category", label: "All types", options: opt(CATEGORIES).filter((o) => all.some((i) => i.category === o.value)) },
            { name: "status", label: "Any status", options: opt(STATUSES) },
            { name: "subject", label: "All subjects", options: subjects.map((s) => ({ value: s, label: s })) },
            { name: "author", label: "All authors", options: tally(all.flatMap((i) => i.authors)).sort((a, b) => a.label.localeCompare(b.label)).map((a) => ({ value: a.label, label: a.label })) },
            { name: "sort", label: "Newest first", options: Object.entries(SORTS).filter(([k]) => k !== "added").map(([value, s]) => ({ value, label: s.label })) },
          ]} />
          {items.length === 0 ? <Empty>No works match these filters.</Empty> : view === "table" ? <Table items={items} /> : view === "timeline" ? <Timeline items={items} /> : view === "covers" ? <Gallery items={items} /> : <Groups items={items} by={view} />}
        </>
      )}
    </>
  );
}

const Marks = ({ i }: { i: Item }) => <>{i.is_demo && <DemoTag />}{i.doc_status === "processing" && <span className="text-xs text-ink-3">Reading file</span>}{(i.doc_status === "failed" || i.doc_status === "no_text") && <span className="text-xs text-bad">{i.doc_status === "failed" ? "File not read" : "No text in file"}</span>}</>;

function Gallery({ items }: { items: Item[] }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(142px,1fr))] gap-x-6 gap-y-8">
      {items.map((i) => (
        <li key={i.id}>
          <Link href={`/library/${i.id}`} className="group block">
            <Cover item={i} className="transition-transform duration-200 group-hover:-translate-y-1" />
            <p className="mt-3 line-clamp-2 text-sm leading-snug font-medium group-hover:underline group-hover:decoration-line-2 group-hover:underline-offset-2">{i.title}</p>
            <p className="mt-0.5 truncate text-sm text-ink-2">{i.authors.join(", ")}</p>
          </Link>
          {i.status === "reading" ? <div className="mt-2"><Progress value={i.progress} /></div> : <p className="mt-0.5 text-xs text-ink-3">{STATUSES[i.status]}</p>}
          <div className="mt-1 flex flex-wrap items-center gap-2"><Rating value={i.rating} /><Marks i={i} /></div>
        </li>
      ))}
    </ul>
  );
}

function Table({ items }: { items: Item[] }) {
  return (
    <div className="panel overflow-x-auto">
      <table className="w-full min-w-[860px] text-sm">
        <thead><tr className="border-b border-line text-left text-ink-2">{["Title", "Author", "Type", "Published", "Subject", "Status", "Rating", "Added"].map((h) => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className="border-b border-line align-top last:border-0 hover:bg-rail/50">
              <td className="max-w-80 px-3 py-2.5"><Link href={`/library/${i.id}`} className="font-medium hover:underline">{i.title}</Link> <Marks i={i} /></td>
              <td className="px-3 py-2.5 text-ink-2">{i.authors.join(", ")}</td><td className="px-3 py-2.5 text-ink-2">{CATEGORIES[i.category as Category]}</td>
              <td className="px-3 py-2.5 whitespace-nowrap text-ink-2">{fmtYear(i)}</td><td className="px-3 py-2.5 text-ink-2">{i.subject}</td>
              <td className="px-3 py-2.5 whitespace-nowrap text-ink-2">{STATUSES[i.status as Status]}{i.status === "reading" && `, ${i.progress}%`}</td><td className="px-3 py-2.5 whitespace-nowrap"><Rating value={i.rating} /></td><td className="px-3 py-2.5 whitespace-nowrap text-ink-2">{fmtDate(i.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Reading life in order: when each work was finished, begun or added. */
function Timeline({ items }: { items: Item[] }) {
  const dated = items.map((i) => (i.finished_on ? { i, d: i.finished_on, verb: "Finished" } : i.started_on ? { i, d: i.started_on, verb: "Started" } : { i, d: i.created_at.slice(0, 10), verb: "Added" })).sort((a, b) => b.d.localeCompare(a.d));
  const months = [...new Set(dated.map((x) => x.d.slice(0, 7)))];
  return (
    <ol className="space-y-8">
      {months.map((m) => (
        <li key={m} className="grid gap-x-8 gap-y-3 md:grid-cols-[150px_1fr]">
          <h2 className="text-lg md:text-right">{new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</h2>
          <ul className="divide-y divide-line border-y border-line">
            {dated.filter((x) => x.d.startsWith(m)).map(({ i, d, verb }) => (
              <li key={i.id} className="flex items-baseline gap-4 py-2.5"><span className="w-28 shrink-0 text-sm text-ink-2">{verb} {Number(d.slice(8))} {new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}</span><span className="min-w-0"><Link href={`/library/${i.id}`} className="font-medium hover:underline">{i.title}</Link> <span className="text-sm text-ink-2">{i.authors.join(", ")}</span> <Marks i={i} /></span></li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function Groups({ items, by }: { items: Item[]; by: "subjects" | "authors" }) {
  const none = by === "subjects" ? "No subject" : "Unknown author";
  const m = new Map<string, Item[]>();
  for (const i of items) for (const k of by === "subjects" ? [i.subject ?? none] : i.authors.length ? i.authors : [none]) m.set(k, [...(m.get(k) ?? []), i]);
  const groups = [...m].sort((a, b) => Number(a[0] === none) - Number(b[0] === none) || b[1].length - a[1].length || a[0].localeCompare(b[0]));
  return (
    <div className="space-y-9">
      {groups.map(([name, list]) => (
        <section key={name}>
          <div className="mb-3 flex items-baseline gap-3 border-b border-line pb-2"><h2>{name}</h2><span className="text-sm text-ink-3">{plural(list.length, "work")}</span></div>
          <ul className="flex flex-wrap gap-5">
            {list.map((i) => <li key={i.id} className="w-[112px]"><Link href={`/library/${i.id}`} className="group block"><Cover item={i} className="text-[0.82rem]" /><p className="mt-2 line-clamp-2 text-xs leading-snug group-hover:underline">{i.title}</p></Link></li>)}
          </ul>
        </section>
      ))}
    </div>
  );
}
