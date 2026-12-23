import type { Metadata } from "next";
import Link from "next/link";
import { ENTRY_KINDS, type EntryKind } from "@/lib/constants";
import { loadEntries } from "@/lib/ai/corpus";
import { one, withParams, type SP } from "@/lib/data";
import { aiConfigured } from "@/lib/env";
import { suggestedLinks } from "@/lib/links";
import { tally } from "@/lib/stats";
import { requirePage } from "@/lib/supabase/server";
import { AiButton } from "@/components/client";
import { EntryCard } from "@/components/entry-card";
import { EntryForm } from "@/components/entry-form";
import { Filters } from "@/components/filters";
import { LinkCard } from "@/components/links";
import { Empty, PageHeader, Section, Tabs, plural } from "@/components/ui";

export const metadata: Metadata = { title: "Commonplace book" };
const PAGE = 30;

export default async function Commonplace({ searchParams }: { searchParams: SP }) {
  const { db } = await requirePage();
  const sp = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, one(v)]));
  const tab = sp.tab || "entries";
  const [all, sources] = await Promise.all([loadEntries(db), db.from("items").select("id, title").order("title").limit(1000)]);
  const labels = tally(all.flatMap((e) => [...new Set([e.topic, ...e.tags].filter((t): t is string => Boolean(t)).map((t) => t.trim()))]));
  const q = sp.q?.toLowerCase(), tag = sp.tag?.toLowerCase();
  const list = all.filter((e) => (!q || [e.title, e.body, e.open_questions, e.item?.title].some((s) => s?.toLowerCase().includes(q))) && (!sp.kind || e.kind === sp.kind) && (!tag || [e.topic, ...e.tags].some((t) => t?.toLowerCase() === tag)) && (!sp.source || e.item_id === sp.source));
  const page = Math.max(1, Number(sp.page) || 1);
  const today = new Date().toISOString().slice(0, 10);
  const open = all.filter((e) => (e.kind === "question" && !e.resolved) || (e.kind === "daily" && e.open_questions));

  return (
    <>
      <PageHeader title="Commonplace book" intro={all.length ? `${plural(all.length, "entry", "entries")}, with ${plural(open.length, "open question")}.` : undefined}><Link href="/commonplace/new" className="btn btn-primary">New entry</Link></PageHeader>
      <Tabs current={tab} tabs={[{ id: "entries", label: "Entries", href: "/commonplace" }, { id: "daily", label: "Daily reflection", href: "/commonplace?tab=daily" }, { id: "questions", label: `Open questions (${open.length})`, href: "/commonplace?tab=questions" }, { id: "connections", label: "Suggested connections", href: "/commonplace?tab=connections" }]} />

      {tab === "daily" ? (
        <div className="grid gap-10 lg:grid-cols-[1fr_330px]">
          <Section title={all.some((e) => e.kind === "daily" && e.entry_date === today) ? "Add to today" : "What stayed with you today?"}>
            <EntryForm key={all.length} preset={{ kind: "daily" }} sources={sources.data ?? []} topics={labels.map((l) => l.label)} tags={labels.map((l) => l.label)} />
          </Section>
          <Section title="Earlier reflections"><ul className="divide-y divide-line border-y border-line">{all.filter((e) => e.kind === "daily").slice(0, 12).map((e) => <li key={e.id}><EntryCard e={e} /></li>)}</ul>{!all.some((e) => e.kind === "daily") && <p className="mt-3 text-ink-3">Your past reflections will be listed here.</p>}</Section>
        </div>
      ) : tab === "questions" ? (
        open.length ? <div className="divide-y divide-line border-y border-line">{open.map((e) => <EntryCard key={e.id} e={e} />)}</div> : <Empty>No open questions. Save an entry as a question, or note what is unanswered in a daily reflection.</Empty>
      ) : tab === "connections" ? <Connections /> : all.length === 0 ? (
        <Empty action={<Link href="/commonplace/new" className="btn btn-primary">Write the first entry</Link>}>A commonplace book is where readers keep passages, arguments and half-formed thoughts together. Start with one quotation or one opinion, however rough.</Empty>
      ) : (
        <>
          <Filters search="Filter entries" defs={[{ name: "kind", label: "All kinds", options: Object.entries(ENTRY_KINDS).filter(([k]) => all.some((e) => e.kind === (k as EntryKind))).map(([value, label]) => ({ value, label })) }, { name: "tag", label: "All topics and tags", options: labels.map((l) => ({ value: l.label, label: `${l.label} (${l.n})` })) }, { name: "source", label: "All sources", options: (sources.data ?? []).filter((s) => all.some((e) => e.item_id === s.id)).map((s) => ({ value: s.id, label: s.title })) }]} />
          {list.length ? <div className="divide-y divide-line border-y border-line">{list.slice((page - 1) * PAGE, page * PAGE).map((e) => <EntryCard key={e.id} e={e} />)}</div> : <Empty>No entries match these filters.</Empty>}
          {list.length > PAGE && <div className="mt-5 flex items-center justify-between text-sm text-ink-2"><span>Page {page} of {Math.ceil(list.length / PAGE)}</span><span className="flex gap-2">{page > 1 && <Link className="btn btn-plain" href={withParams("/commonplace", sp, { page: String(page - 1) })}>Newer</Link>}{page * PAGE < list.length && <Link className="btn btn-plain" href={withParams("/commonplace", sp, { page: String(page + 1) })}>Older</Link>}</span></div>}
        </>
      )}
    </>
  );

  async function Connections() {
    const links = await suggestedLinks(db, 60);
    const { count } = await db.from("edges").select("id", { count: "exact", head: true }).eq("status", "suggested");
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-4"><AiButton primary task="connections" label="Look for connections" busy="Comparing your notes" configured={aiConfigured()} /></div>
        <p className="max-w-[68ch] text-ink-2">AI compares your notes and sources and proposes links between them. Each stays marked as inferred, here and in the graph, until you confirm it. Rejected links are not suggested again.</p>
        {links.length ? <ul className="space-y-3">{links.map((l) => <LinkCard key={l.id} l={l} />)}</ul> : <Empty>There are no suggestions waiting for review.</Empty>}
        {(count ?? 0) > links.length && <p className="text-sm text-ink-3">Showing the newest {links.length} of {count}.</p>}
      </div>
    );
  }
}
