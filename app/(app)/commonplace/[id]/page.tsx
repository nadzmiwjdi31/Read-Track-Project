import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ENTRY_KINDS } from "@/lib/constants";
import { deleteEntry } from "@/lib/actions";
import { ENTRY_COLS, loadEntries } from "@/lib/ai/corpus";
import { isUuid, one, type SP } from "@/lib/data";
import { aiConfigured } from "@/lib/env";
import { linksOf, linkTargets } from "@/lib/links";
import { tally } from "@/lib/stats";
import { must, requirePage } from "@/lib/supabase/server";
import type { EntryWithItem, Insight } from "@/lib/types";
import { AiButton, ConfirmButton } from "@/components/client";
import { EntryForm } from "@/components/entry-form";
import { AddLink, LinkCard } from "@/components/links";
import { ResolveToggle } from "@/components/resolve-toggle";
import { DemoTag, InferredTag, Section, Tag, fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Entry" };

export default async function EntryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { db } = await requirePage();
  const { id } = await params;
  const e = isUuid(id) ? (must(await db.from("entries").select(ENTRY_COLS).eq("id", id).maybeSingle()) as unknown as EntryWithItem | null) : null;
  if (!e) notFound();

  if (one((await searchParams).edit)) {
    const [entries, sources] = await Promise.all([loadEntries(db), db.from("items").select("id, title").order("title").limit(1000)]);
    const labels = tally(entries.flatMap((x) => [x.topic, ...x.tags])).map((l) => l.label);
    return <><h1 className="mb-7">Edit entry</h1><EntryForm entry={e} sources={sources.data ?? []} topics={labels} tags={labels} /></>;
  }

  const [links, targets, dev] = await Promise.all([linksOf(db, "entry", id), linkTargets(db, id), db.from("insights").select("*").eq("kind", "development").eq("topic", id).order("created_at", { ascending: false }).limit(1).maybeSingle()]);
  const quoted = e.kind === "quotation" || e.kind === "passage", d = dev.data as Insight | null;
  return (
    <div className="space-y-10">
      <article>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="flex flex-wrap items-center gap-3 text-ink-2">{ENTRY_KINDS[e.kind]}<time dateTime={e.entry_date}>{fmtDate(e.entry_date)}</time>{e.is_demo && <DemoTag />}</p>
          <div className="flex flex-wrap items-center gap-1">{e.kind === "question" && <ResolveToggle id={id} resolved={e.resolved} />}<Link href={`/commonplace/${id}?edit=1`} className="btn btn-plain">Edit</Link><ConfirmButton label="Delete" confirm="Delete this entry" action={deleteEntry.bind(null, id)} onDone="/commonplace" /></div>
        </div>
        {e.title && <h1 className="mb-4 max-w-[28ch]">{e.title}</h1>}
        <div className={`max-w-[66ch] whitespace-pre-line ${quoted ? "font-serif text-2xl leading-snug" : "font-serif text-xl leading-relaxed"}`}>{quoted ? `“${e.body.replace(/^[“"]|[”"]$/g, "")}”` : e.body}</div>
        {e.open_questions && <p className="mt-5 max-w-[66ch]"><span className="font-semibold">Still open: </span>{e.open_questions}</p>}
        <div className="mt-6 flex flex-wrap items-center gap-2">
          {e.item && <Link href={e.chunk_id ? `/library/${e.item.id}?tab=text&passage=${e.chunk_id}` : `/library/${e.item.id}`} className="link mr-2">{e.item.title}{e.item.authors.length ? `, ${e.item.authors.join(", ")}` : ""}{e.page_ref ? `, ${e.page_ref}` : ""}</Link>}
          {e.topic && <Tag href={`/evolution?topic=${encodeURIComponent(e.topic)}`}>{e.topic}</Tag>}{e.tags.map((t) => <Tag key={t} href={`/commonplace?tag=${encodeURIComponent(t)}`}>{t}</Tag>)}
        </div>
      </article>

      <Section title="Connections"><div className="space-y-3">{links.length > 0 && <ul className="space-y-3">{links.map((l) => <LinkCard key={l.id} l={l} />)}</ul>}<AddLink from={{ type: "entry", id }} targets={targets} /></div></Section>

      <Section title="Developing this idea" aside={d && `Written by AI, ${fmtDate(d.created_at)}`}>
        {d && (
          <div className="inferred mb-4 max-w-[78ch] space-y-4 px-5 py-4">
            <p>{d.body}</p>
            <div><h3>Ways to take it further</h3><ul className="mt-1.5 space-y-2">{(d.payload.directions as { direction: string; first_step: string }[]).map((x, i) => <li key={i}>{x.direction} <span className="block text-sm text-ink-2">First step: {x.first_step}</span></li>)}</ul></div>
            <div><h3>The strongest objection</h3><p className="mt-1">{d.payload.objection}</p></div><InferredTag />
          </div>
        )}
        <AiButton task="develop" body={{ entry_id: id }} label={d ? "Think it through again" : "Suggest where this could go"} busy="Reading your notebook" configured={aiConfigured()} />
      </Section>
    </div>
  );
}
