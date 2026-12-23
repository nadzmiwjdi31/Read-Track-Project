import Link from "next/link";
import { STATUSES } from "@/lib/constants";
import { getInsights, getSettings } from "@/lib/data";
import { aiConfigured } from "@/lib/env";
import { labelRefs } from "@/lib/links";
import { loadGraph } from "@/lib/load-graph";
import { emerging, lastMonths, monthLabel, readingCounts, tally, themes } from "@/lib/stats";
import { requirePage } from "@/lib/supabase/server";
import type { Insight } from "@/lib/types";
import { WIDGETS, resolveWidgets, type WidgetId } from "@/lib/widgets";
import { BarList, MonthColumns } from "@/components/charts";
import { AiButton } from "@/components/client";
import { Customise } from "@/components/customise";
import { DemoButton } from "@/components/demo-button";
import { Cover, DemoTag, Empty, EvidenceList, InferredTag, Progress, Tag, fmtDate, plural } from "@/components/ui";

const Rows = ({ children }: { children: React.ReactNode }) => <ul className="divide-y divide-line border-y border-line">{children}</ul>;
const None = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-ink-3">{children}</p>;

export default async function Dashboard() {
  const { db } = await requirePage();
  const [{ graph, items, entries, edges }, settings, insights] = await Promise.all([loadGraph(db), getSettings(db), getInsights(db, ["weekly", "contradiction", "counterargument", "recommendation"])]);
  const c = readingCounts(items), ai = aiConfigured();
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  if (!items.length && !entries.length) return (
    <div className="max-w-2xl"><h1>Your workspace is ready</h1><p className="mt-3 text-lg text-ink-2">Mindspace grows from what you put in it: what you read, what you make of it, and what you still wonder about.</p>
      <ul className="mt-8 divide-y divide-line border-y border-line">{[["Import a folder of books and papers", "PDF, EPUB and Word files, read and indexed so you can search inside them.", "/library/new?tab=files"], ["Add one book by hand", "Look up its details by title or ISBN.", "/library/new"], ["Write down something you believe", "The first entry in a record of how your views develop.", "/commonplace/new?kind=opinion"]].map(([t, d, h]) => <li key={h}><Link href={h} className="group block py-4"><span className="font-serif text-xl font-medium group-hover:underline">{t}</span><span className="block text-ink-2">{d}</span></Link></li>)}</ul>
      <div className="mt-7"><DemoButton /><p className="mt-2 text-sm text-ink-2">Twelve real works with an imaginary reader&rsquo;s notes, clearly labelled and removable in one step.</p></div></div>
  );

  const figures: [string, number, string][] = [["Books read", c.booksRead, "/library?category=book&status=completed"], ["Reading now", c.reading, "/library?status=reading"], ["Articles collected", c.articles, "/library?view=table"], ["Research papers", c.papers, "/library?category=paper"], ["Notes and quotations", entries.length, "/commonplace"]];
  const active = (k: string) => insights.filter((i) => i.kind === k && i.status === "active");
  const own = entries.filter((e) => !["quotation", "passage"].includes(e.kind));
  const nothingYet = (what: string) => <None>{ai ? `No ${what} yet.` : <>AI writes this one. <Link className="link" href="/settings#ai">Connect a key</Link> to turn it on.</>}</None>;
  const brief = (list: Insight[], what: string, href: string) => list.length ? <><div className="space-y-4">{list.slice(0, 3).map((i) => <div key={i.id}><h3><Link href={href} className="hover:underline">{i.title}</Link></h3><p className="mt-0.5 line-clamp-4 text-sm">{i.body}</p>{i.evidence[0] && <div className="mt-1.5"><EvidenceList items={i.evidence.slice(0, 1)} compact /></div>}</div>)}</div><p className="mt-3"><InferredTag /></p></> : nothingYet(what);
  const fresh = edges.filter((e) => e.origin === "ai" || e.origin === "user").sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);
  const names = await labelRefs(db, fresh.flatMap((e) => [{ type: e.source_type, id: e.source_id }, { type: e.target_type, id: e.target_id }]));

  const body: Record<WidgetId, () => React.ReactNode> = {
    reading: () => { const l = items.filter((i) => i.status === "reading"); return l.length ? <ul className="space-y-5">{l.slice(0, 4).map((i) => <li key={i.id} className="flex gap-4"><Link href={`/library/${i.id}`} className="w-14 shrink-0" tabIndex={-1} aria-hidden><Cover item={i} className="text-[0.4rem]" /></Link><div className="min-w-0 flex-1"><Link href={`/library/${i.id}`} className="font-medium hover:underline">{i.title}</Link> {i.is_demo && <DemoTag />}<p className="text-sm text-ink-2">{i.authors.join(", ")}</p><div className="mt-2.5 flex items-center gap-3"><div className="flex-1"><Progress value={i.progress} /></div><span className="text-sm text-ink-2 tabular-nums">{i.progress}%</span></div></div></li>)}</ul> : <None>Nothing in progress. Set a work to “{STATUSES.reading}” to follow it here.</None>; },
    activity: () => <MonthColumns noun="works" data={lastMonths(12).map((m) => ({ label: monthLabel(m), n: items.filter((i) => i.finished_on?.startsWith(m)).length }))} />,
    subjects: () => <BarList data={tally(items.map((i) => i.subject))} noun="works" head="Subject" max={6} />,
    authors: () => <BarList data={tally([...items.flatMap((i) => i.authors), ...entries.flatMap((e) => e.item?.authors ?? [])])} noun="records" head="Author" max={6} />,
    ideas: () => { const l = own.filter((e) => ["opinion", "argument", "research_idea", "unfinished"].includes(e.kind)).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 4); return l.length ? <Rows>{l.map((e) => <li key={e.id} className="py-2.5"><Link href={`/commonplace/${e.id}`} className="font-medium hover:underline">{e.title ?? e.body.slice(0, 80)}</Link><p className="line-clamp-2 text-sm text-ink-2">{e.body}</p></li>)}</Rows> : <None>Opinions, arguments and unfinished thoughts appear here.</None>; },
    concepts: () => { const l = graph.nodes.filter((n) => ["concept", "theory", "event"].includes(n.kind) && n.degree > 0).sort((a, b) => b.degree - a.degree).slice(0, 7); return l.length ? <Rows>{l.map((n) => <li key={n.key} className="flex justify-between gap-4 py-2 text-sm"><Link className="hover:underline" href={`/graph?focus=${encodeURIComponent(n.key)}`}>{n.label}</Link><span className="text-ink-2">{plural(n.degree, "connection")}</span></li>)}</Rows> : <None>Tag a work or give a note a topic to begin.</None>; },
    interests: () => { const l = emerging(themes(items, entries)).slice(0, 8); return l.length ? <div className="flex flex-wrap gap-2">{l.map((t) => <Tag key={t.label} href={`/commonplace?tag=${encodeURIComponent(t.label)}`}>{t.label}</Tag>)}</div> : <None>No theme has first appeared in the past 60 days.</None>; },
    materials: () => <Rows>{items.slice(0, 5).map((i) => <li key={i.id} className="flex items-baseline justify-between gap-4 py-2"><span className="min-w-0"><Link href={`/library/${i.id}`} className="font-medium hover:underline">{i.title}</Link> <span className="text-sm text-ink-2">{i.authors.join(", ")}</span></span><span className="shrink-0 text-sm text-ink-3">{fmtDate(i.created_at)}</span></li>)}</Rows>,
    quotations: () => { const l = entries.filter((e) => e.kind === "quotation").slice(0, 2); return l.length ? <div className="space-y-5">{l.map((e) => <figure key={e.id}><blockquote className="quote line-clamp-6">“{e.body}”</blockquote><figcaption className="mt-1.5 text-sm text-ink-2"><Link className="hover:underline" href={`/commonplace/${e.id}`}>{e.item ? `${e.item.title}${e.page_ref ? `, ${e.page_ref}` : ""}` : fmtDate(e.entry_date)}</Link></figcaption></figure>)}</div> : <None>Quotations you save appear here.</None>; },
    reflections: () => { const l = entries.filter((e) => e.kind === "daily" || e.kind === "reflection").slice(0, 3); return <>{l.length ? <Rows>{l.map((e) => <li key={e.id} className="py-2.5"><p className="text-sm text-ink-3">{fmtDate(e.entry_date)}</p><Link href={`/commonplace/${e.id}`} className="font-medium hover:underline">{e.title ?? "Reflection"}</Link><p className="line-clamp-2 text-sm text-ink-2">{e.body}</p></li>)}</Rows> : <None>No reflections yet.</None>}<Link href="/commonplace?tab=daily" className="btn btn-plain mt-3">Write today&rsquo;s reflection</Link></>; },
    connections: () => fresh.length ? <Rows>{fresh.map((e) => { const a = names.get(`${e.source_type}:${e.source_id}`), b = names.get(`${e.target_type}:${e.target_id}`); return a && b ? <li key={e.id} className="py-2 text-sm"><Link className="font-medium hover:underline" href={a.href!}>{a.label}</Link> <span className="text-ink-2">{e.relation}</span> <Link className="font-medium hover:underline" href={b.href!}>{b.label}</Link> {e.status === "suggested" && <InferredTag>Inferred</InferredTag>}</li> : null; })}</Rows> : <None>Connections you draw, or that AI suggests, appear here.</None>,
    weekly: () => <>{brief(active("weekly"), "observations", "/profile")}<div className="mt-4"><AiButton task="weekly" label="Write this week’s notes" busy="Reading your week" configured={ai} /></div></>,
    contradictions: () => brief(active("contradiction"), "contradictions found", "/observatory?view=contradiction"),
    counterarguments: () => brief(active("counterargument"), "counterarguments", "/observatory"),
    recommended: () => { const l = active("recommendation").slice(0, 4); return l.length ? <><Rows>{l.map((r) => <li key={r.id} className="py-2"><Link href="/discover" className="font-medium hover:underline">{r.title}</Link> <span className="text-sm text-ink-2">{r.payload.author}</span><p className="text-sm text-ink-2">{r.payload.reason}</p></li>)}</Rows><p className="mt-3"><InferredTag>Suggested by AI</InferredTag></p></> : nothingYet("recommendations"); },
    questions: () => { const l = entries.filter((e) => (e.kind === "question" && !e.resolved) || (e.kind === "daily" && e.open_questions)).slice(0, 5); return l.length ? <Rows>{l.map((e) => <li key={e.id} className="py-2.5"><Link href={`/commonplace/${e.id}`} className="font-serif text-lg leading-snug hover:underline">{e.kind === "daily" ? e.open_questions : (e.title ?? e.body)}</Link></li>)}</Rows> : <None>No open questions.</None>; },
  };
  const widgets = resolveWidgets(settings.widgets), on = widgets.filter((w) => w.on);
  return (
    <>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4"><h1>{today}</h1><Customise initial={widgets} /></header>
      <dl className="mb-11 flex flex-wrap gap-y-5 border-y border-line py-4">
        {figures.map(([label, n, href]) => <Link key={label} href={href} className="group min-w-[9.5rem] flex-1 pr-6"><dt className="text-sm text-ink-2 group-hover:underline">{label}</dt><dd className="font-serif text-2xl font-medium">{n}</dd></Link>)}
      </dl>
      {on.length === 0 ? <Empty>Every section is switched off. Use Customise to bring some back.</Empty> : (
        // Two independent stacks keep reading order and avoid gaps beneath short widgets.
        <div className="grid gap-x-14 gap-y-11 lg:grid-cols-2">{[0, 1].map((col) => <div key={col} className="min-w-0 space-y-11">{on.filter((_, i) => i % 2 === col).map((w) => <section key={w.id} aria-labelledby={`w-${w.id}`}><h2 id={`w-${w.id}`} className="mb-3">{WIDGETS[w.id]}</h2>{body[w.id]()}</section>)}</div>)}</div>
      )}
    </>
  );
}
