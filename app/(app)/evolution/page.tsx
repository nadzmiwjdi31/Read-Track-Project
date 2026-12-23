import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { ENTRY_KINDS, POSITION_KINDS } from "@/lib/constants";
import { loadEntries, loadItems } from "@/lib/ai/corpus";
import { getInsights, one, withParams, type SP } from "@/lib/data";
import { aiConfigured } from "@/lib/env";
import { tally } from "@/lib/stats";
import { requirePage } from "@/lib/supabase/server";
import type { EntryWithItem, Evidence, Insight, Item } from "@/lib/types";
import { AiButton } from "@/components/client";
import { InsightActions } from "@/components/insight-card";
import { InfluenceButton } from "@/components/work-buttons";
import { DemoTag, Empty, EvidenceList, InferredTag, PageHeader, Section, fmtDate, plural } from "@/components/ui";

export const metadata: Metadata = { title: "Opinion evolution" };

export default async function Evolution({ searchParams }: { searchParams: SP }) {
  const { db } = await requirePage();
  const sp = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, one(v)]));
  const [entries, items] = await Promise.all([loadEntries(db, POSITION_KINDS), loadItems(db)]);
  const topics = tally(entries.map((e) => e.topic));
  if (!topics.length) return <><PageHeader title="Opinion evolution" /><Empty action={<Link href="/commonplace/new?kind=opinion" className="btn btn-primary">Record an opinion</Link>}>Give an opinion, argument or reflection a topic, and it begins a timeline here. Add another on the same topic later to see what changed. You can date an entry in the past.</Empty></>;

  const topic = topics.find((t) => t.label.toLowerCase() === sp.topic?.toLowerCase()) ?? topics[0];
  const list = entries.filter((e) => e.topic?.trim().toLowerCase() === topic.label.toLowerCase()).sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.created_at.localeCompare(b.created_at));
  const ins = (await getInsights(db, ["evolution"])).find((i) => i.topic === topic.label.trim().toLowerCase());
  const { data: edges } = await db.from("edges").select("source_id, target_id").eq("relation", "influenced").eq("source_type", "item").eq("target_type", "entry");
  const confirmed = new Set((edges ?? []).map((e) => `${e.source_id}|${e.target_id}`));
  const between = (a: string, b: string) => items.filter((i) => { const d = i.finished_on ?? i.started_on; return d && d > a && d <= b; }).sort((x, y) => (x.finished_on ?? x.started_on!).localeCompare(y.finished_on ?? y.started_on!));
  const a = list.find((e) => e.id === sp.a) ?? list[0], b = list.find((e) => e.id === sp.b) ?? list[list.length - 1];

  return (
    <>
      <PageHeader title="Opinion evolution" intro="Your dated opinions, arguments and reflections on one topic, in order." ><Link href={`/commonplace/new?kind=opinion&topic=${encodeURIComponent(topic.label)}`} className="btn btn-primary">Record where you stand now</Link></PageHeader>
      <nav aria-label="Topics" className="mb-8 flex flex-wrap gap-2">{topics.map((t) => <Link key={t.label} href={`/evolution?topic=${encodeURIComponent(t.label)}`} aria-current={t.label === topic.label ? "page" : undefined} className={clsx("rounded-md border px-3 py-1 text-sm transition-colors", t.label === topic.label ? "border-navy bg-navy text-white" : "border-line-2 bg-sheet hover:border-ink-3")}>{t.label} <span className={t.label === topic.label ? "text-white/80" : "text-ink-3"}>{t.n}</span></Link>)}</nav>

      <div className="space-y-12">
        <Section title={topic.label} aside={list.length > 1 ? `${plural(list.length, "entry", "entries")}, ${fmtDate(list[0].entry_date)} to ${fmtDate(list[list.length - 1].entry_date)}` : undefined}>
          <ol className="relative ml-1.5 border-l border-line-2">
            {list.map((e, i) => (
              <li key={e.id}>
                {i > 0 && <Between list={between(list[i - 1].entry_date, e.entry_date)} e={e} confirmed={confirmed} />}
                <div className="relative pb-7 pl-7"><span className="absolute top-1.5 -left-[6.5px] h-3 w-3 rounded-full border-2 border-paper bg-navy" aria-hidden />
                  <p className="flex flex-wrap items-center gap-3 text-sm text-ink-2"><time dateTime={e.entry_date} className="font-semibold text-ink">{fmtDate(e.entry_date)}</time>{ENTRY_KINDS[e.kind]}{e.is_demo && <DemoTag />}</p>
                  <Link href={`/commonplace/${e.id}`} className="group mt-1 block max-w-[72ch]">{e.title && <h3 className="font-serif text-xl font-medium group-hover:underline">{e.title}</h3>}<p className="mt-1 whitespace-pre-line">{e.body}</p></Link></div>
              </li>
            ))}
          </ol>
          {list.length < 2 && <p className="mt-1 max-w-[65ch] text-ink-2">One entry is a position. A second, whenever you write it, makes a timeline.</p>}
        </Section>

        {list.length > 1 && (
          <Section title="Compare two moments">
            <div className="grid gap-6 md:grid-cols-2">{([["a", a], ["b", b]] as [string, EntryWithItem][]).map(([k, e]) => (
              <div key={k} className="panel p-5">
                <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label={k === "a" ? "First entry" : "Second entry"}>{list.map((x) => <Link key={x.id} scroll={false} href={withParams("/evolution", { ...sp, topic: topic.label }, { [k]: x.id })} aria-current={x.id === e.id ? "true" : undefined} className={clsx("rounded-[4px] px-2 py-0.5 text-xs", x.id === e.id ? "bg-navy text-white" : "bg-rail text-ink-2 hover:bg-line")}>{fmtDate(x.entry_date)}</Link>)}</div>
                {e.title && <h3 className="font-serif text-xl font-medium">{e.title}</h3>}<p className="mt-2 font-serif text-lg leading-relaxed whitespace-pre-line">{e.body}</p>
              </div>))}</div>
          </Section>
        )}

        {list.length > 1 && (
          <Section title="What changed" aside={ins && `Written by AI, ${fmtDate(ins.created_at)}`}>
            {ins && <Analysis i={ins} last={list[list.length - 1]} confirmed={confirmed} items={items} />}
            <AiButton task="evolution" body={{ topic: topic.label }} label={ins ? "Trace it again" : "Trace what changed"} busy="Comparing entries" configured={aiConfigured()} />
          </Section>
        )}
      </div>
    </>
  );
}

function Between({ list, e, confirmed }: { list: Item[]; e: EntryWithItem; confirmed: Set<string> }) {
  if (!list.length) return null;
  return (
    <div className="pb-6 pl-7 text-sm"><details><summary className="text-ink-3 hover:text-ink">You read {plural(list.length, "work")} in between. Being read at the time does not mean it changed your view.</summary>
      <ul className="mt-2 space-y-1.5">{list.map((i) => <li key={i.id} className="flex flex-wrap items-baseline gap-x-3"><Link className="link" href={`/library/${i.id}`}>{i.title}</Link><span className="text-ink-3">{i.finished_on ? "finished" : "started"} {fmtDate(i.finished_on ?? i.started_on)}</span><InfluenceButton itemId={i.id} entryId={e.id} confirmed={confirmed.has(`${i.id}|${e.id}`)} /></li>)}</ul></details></div>
  );
}

function Analysis({ i, last, confirmed, items }: { i: Insight; last: EntryWithItem; confirmed: Set<string>; items: Item[] }) {
  const p = i.payload as { changes: { what: string; from: Evidence; to: Evidence }[]; constants: { argument: string; evidence: Evidence[] }[]; reconsidered: { assumption: string; evidence: Evidence[] }[]; possible_sources: { item_id: string; title: string; overlap: string }[] };
  const block = (title: string, rows: { t: string; ev: Evidence[] }[], none: string) => <div><h3 className="mb-2">{title}</h3>{rows.length ? <ul className="space-y-3">{rows.map((r, n) => <li key={n}><p>{r.t}</p><div className="mt-1"><EvidenceList items={r.ev} compact /></div></li>)}</ul> : <p className="text-sm text-ink-3">{none}</p>}</div>;
  return (
    <div className="inferred mb-4 space-y-6 px-5 py-4">
      <p className="max-w-[74ch] font-serif text-lg leading-relaxed">{i.body}</p>
      {p.changes.length > 0 && <div><h3 className="mb-2">Changes</h3><ul className="space-y-4">{p.changes.map((c, n) => <li key={n}><p>{c.what}</p><div className="mt-1.5 grid gap-4 md:grid-cols-2">{[c.from, c.to].map((e, k) => <EvidenceList key={k} items={[e]} compact />)}</div></li>)}</ul></div>}
      <div className="grid gap-7 md:grid-cols-2">{block("What stayed the same", p.constants.map((c) => ({ t: c.argument, ev: c.evidence })), "Nothing was found that runs through every entry.")}{block("Assumptions reconsidered", p.reconsidered.map((c) => ({ t: c.assumption, ev: c.evidence })), "None that the entries clearly show.")}</div>
      {p.possible_sources.length > 0 && <div><h3>Read during this period</h3><p className="mb-2 text-sm text-ink-2">These overlap in time and theme. Only you can say whether they changed your mind.</p><ul className="space-y-2">{p.possible_sources.filter((s) => items.some((x) => x.id === s.item_id)).map((s) => <li key={s.item_id}><Link href={`/library/${s.item_id}`} className="link">{s.title}</Link> <span className="text-ink-2">{s.overlap}</span> <InfluenceButton itemId={s.item_id} entryId={last.id} confirmed={confirmed.has(`${s.item_id}|${last.id}`)} /></li>)}</ul></div>}
      <div><InferredTag /><InsightActions i={i} /></div>
    </div>
  );
}
