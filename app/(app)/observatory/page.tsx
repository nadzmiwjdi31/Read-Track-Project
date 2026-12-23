import type { Metadata } from "next";
import Link from "next/link";
import { BIASES, DIMENSIONS, OWN_VOICE, SOURCE_CLASS, type Dimension } from "@/lib/constants";
import { loadEntries, loadItems } from "@/lib/ai/corpus";
import { getInsights, one, type SP } from "@/lib/data";
import { aiConfigured } from "@/lib/env";
import { sourceClasses, tally } from "@/lib/stats";
import { requirePage } from "@/lib/supabase/server";
import type { Evidence, Insight, Verification } from "@/lib/types";
import { BarList } from "@/components/charts";
import { AiButton } from "@/components/client";
import { InsightCard } from "@/components/insight-card";
import { AddWorkButton } from "@/components/work-buttons";
import { Empty, EvidenceList, Notice, PageHeader, Section, Tabs, VerificationNote, plural } from "@/components/ui";

export const metadata: Metadata = { title: "Thinking observatory" };

const LENS = {
  ideology: { label: "Tendencies", intro: "Where your recorded statements fall on six long-standing questions. The two columns hold your own words. There is no score and no political label, because a tally of quotations is not a position.", button: "Examine my statements" },
  sources: { label: "Source diversity", intro: "Counted directly from your library, with no AI involved. It is only as complete as the region, publisher and perspective you record for each work.", button: "" },
  bias: { label: "Reasoning patterns", intro: "Possible patterns in particular arguments. Each comes with the case that it is sound reasoning after all, and something you could check. This describes writing, not character.", button: "Look for patterns" },
  contradiction: { label: "Contradictions", intro: "Pairs of statements that seem to conflict. Changing your mind, or judging different circumstances differently, is not a contradiction, and each pair is classified accordingly.", button: "Compare my statements" },
  blind_spot: { label: "Blind spots", intro: "Perspectives your notes and library may be missing, with the strongest version of the case and works that make it.", button: "Look for blind spots" },
} as const;
type Lens = keyof typeof LENS;
const CLASS: Record<string, string> = { contradiction: "Apparent contradiction", change_of_view: "Change of view", context_dependent: "Depends on context" };

export default async function Observatory({ searchParams }: { searchParams: SP }) {
  const { db } = await requirePage();
  const t = one((await searchParams).view);
  const lens: Lens = t in LENS ? (t as Lens) : "ideology";
  const { intro, button } = LENS[lens];
  const own = lens === "sources" ? 0 : (await loadEntries(db, OWN_VOICE)).length;
  const found = lens === "sources" ? [] : await getInsights(db, [lens], { all: true });
  const live = found.filter((f) => f.status !== "dismissed"), dismissed = found.length - live.length;
  return (
    <>
      <PageHeader title="Thinking observatory" intro="A way to examine how you reason, using only what you have written down. It is an analytical tool, not a psychological assessment." />
      <Tabs current={lens} tabs={(Object.keys(LENS) as Lens[]).map((k) => ({ id: k, label: LENS[k].label, href: k === "ideology" ? "/observatory" : `/observatory?view=${k}` }))} />
      <p className="mb-5 max-w-[72ch] text-ink-2">{intro}</p>
      {lens === "sources" ? <Sources /> : own < 3 ? <Empty action={<Link href="/commonplace/new?kind=opinion" className="btn btn-primary">Record an opinion</Link>}>This needs at least three notes, opinions or reflections in your own words, and you have {own}. Quotations do not count, since they are someone else&rsquo;s.</Empty> : (
        <div className="space-y-5">
          <AiButton primary={!live.length} task="observe" body={{ lens }} label={live.length ? "Examine again" : button} busy="Reading your notes" configured={aiConfigured()} />
          {live.length ? live.map((i) => <Finding key={i.id} i={i} />) : <Notice>Nothing has been examined yet. This reads your {plural(own, "note")} and quotes the ones each finding rests on.</Notice>}
          {dismissed > 0 && <p className="text-sm text-ink-3">{plural(dismissed, "dismissed finding")} hidden.</p>}
        </div>
      )}
    </>
  );

  async function Sources() {
    const items = await loadItems(db);
    if (!items.length) return <Empty action={<Link href="/library/new" className="btn btn-primary">Add to library</Link>}>Add some works to see where your information comes from.</Empty>;
    const scored = items.filter((i) => SOURCE_CLASS[i.category]);
    const regions = tally(scored.map((i) => i.source_region)), views = tally(scored.map((i) => i.perspective)), pubs = tally(scored.map((i) => i.publisher));
    const missing = scored.filter((i) => !i.source_region || !i.perspective);
    const top = regions[0], known = regions.reduce((s, r) => s + r.n, 0);
    // Opposing arguments are counted only where a connection says one record disputes another.
    const { data: edges } = await db.from("edges").select("relation").eq("status", "confirmed");
    const opposed = (edges ?? []).filter((e) => /disput|oppos|challeng|critici|reject|counter|rebut|question|against|opposite/i.test(e.relation)).length;
    return (
      <div className="space-y-11">
        <ul className="max-w-[72ch] list-disc space-y-1.5 pl-5">
          {top && known > 2 && <li>{Math.round((top.n / known) * 100)}% of works with a recorded origin come from {top.label}{regions.length > 1 ? `; ${plural(regions.length, "region")} are represented in all` : ""}.</li>}
          {views.length > 0 && <li>{plural(views.length, "theoretical perspective")} recorded, the most common being {views[0].label.toLowerCase()}.</li>}
          <li>{opposed ? `${plural(opposed, "confirmed connection")} in your graph ${opposed === 1 ? "links" : "link"} works or notes that disagree with each other.` : "None of the confirmed connections in your graph links works that disagree with each other."}</li>
          {missing.length > 0 && <li>{plural(missing.length, "work")} {missing.length === 1 ? "has" : "have"} no region or perspective recorded, so the picture below is partial. {missing.slice(0, 3).map((i, n) => <span key={i.id}>{n > 0 && ", "}<Link className="link" href={`/library/${i.id}/edit`}>{i.title}</Link></span>)}</li>}
        </ul>
        <div className="grid gap-x-14 gap-y-11 lg:grid-cols-2">
          <Section title="Where sources come from">{regions.length ? <BarList data={regions} noun="works" head="Region" /> : <p className="text-ink-3">No regions recorded yet.</p>}</Section>
          <Section title="Scholarly and journalistic"><BarList data={sourceClasses(items)} noun="works" head="Kind of source" /></Section>
          <Section title="Theoretical perspectives">{views.length ? <BarList data={views} noun="works" head="Perspective" /> : <p className="text-ink-3">No perspectives recorded yet.</p>}</Section>
          <Section title="Publications">{pubs.length ? <BarList data={pubs} noun="works" head="Publication" /> : <p className="text-ink-3">No publishers recorded yet.</p>}</Section>
        </div>
      </div>
    );
  }
}

function Finding({ i }: { i: Insight }) {
  const p = i.payload;
  if (i.kind === "ideology") {
    const [a, b] = DIMENSIONS[p.dimension as Dimension];
    return (
      <InsightCard i={i} hideEvidence>
        {p.conditions && <p className="mt-2 max-w-[74ch]"><span className="font-semibold">When it shifts: </span>{p.conditions}</p>}
        <div className="mt-4 grid gap-6 border-t border-line pt-4 md:grid-cols-2">{([[a, p.first], [b, p.second]] as [string, Evidence[]][]).map(([name, ev]) => <div key={name}><p className="mb-2 text-sm font-semibold">Towards {name.toLowerCase()} <span className="font-normal text-ink-2">({plural(ev.length, "statement")})</span></p>{ev.length ? <EvidenceList items={ev} compact /> : <p className="text-sm text-ink-3">No statement recorded.</p>}</div>)}</div>
      </InsightCard>
    );
  }
  if (i.kind === "contradiction") return (
    <InsightCard i={i} hideEvidence>
      <p className="mt-2 text-sm font-semibold">{CLASS[p.classification]}</p>
      <div className="mt-3 grid gap-6 border-y border-line py-4 md:grid-cols-2">{i.evidence.map((e, n) => <div key={n}><p className="mb-1.5 text-sm font-semibold">{n === 0 ? "Earlier" : "Later"}</p><EvidenceList items={[e]} /></div>)}</div>
      <p className="mt-3 max-w-[74ch]"><span className="font-semibold">Context: </span>{p.context}</p><p className="mt-2 max-w-[74ch] font-serif text-lg">{p.question}</p>
    </InsightCard>
  );
  if (i.kind === "bias") return (
    <InsightCard i={i}><p className="mt-2 text-sm font-semibold">Possible {BIASES[p.bias as keyof typeof BIASES].toLowerCase()}</p><p className="mt-2 max-w-[74ch]"><span className="font-semibold">The other reading: </span>{p.charitable}</p><p className="mt-2 max-w-[74ch]"><span className="font-semibold">Something to check: </span>{p.check}</p></InsightCard>
  );
  return (
    <InsightCard i={i}>
      <p className="mt-2 max-w-[74ch]"><span className="font-semibold">Why it is suspected: </span>{p.why}</p><p className="mt-2 max-w-[74ch]"><span className="font-semibold">The case you have not met: </span>{p.counterargument}</p>
      {p.works?.length > 0 && <ul className="mt-3 divide-y divide-line border-y border-line">{(p.works as { title: string; author: string; year: string | null; kind: string; why: string; verification: Verification }[]).map((w) => <li key={w.title} className="flex flex-wrap items-start justify-between gap-3 py-2.5 text-sm"><div className="min-w-0 flex-1 basis-80"><span className="font-medium">{w.title}</span>, {w.author}{w.year && ` (${w.year})`}<p className="text-ink-2">{w.why}</p><VerificationNote v={w.verification} /></div><AddWorkButton work={{ title: w.title, author: w.author, year: w.year, type: w.kind }} /></li>)}</ul>}
    </InsightCard>
  );
}
