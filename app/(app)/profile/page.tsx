import type { Metadata } from "next";
import Link from "next/link";
import { CATEGORIES } from "@/lib/constants";
import { loadEntries, loadItems } from "@/lib/ai/corpus";
import { getInsights, getSettings } from "@/lib/data";
import { aiConfigured } from "@/lib/env";
import { emerging, lastMonths, monthLabel, sustained, tally, themes } from "@/lib/stats";
import { requirePage } from "@/lib/supabase/server";
import type { Insight } from "@/lib/types";
import { BarList, MonthColumns } from "@/components/charts";
import { AiButton } from "@/components/client";
import { InsightCard } from "@/components/insight-card";
import { Empty, Notice, PageHeader, Section, Tag, fmtDate, plural } from "@/components/ui";

export const metadata: Metadata = { title: "Intellectual profile" };

const ASPECTS: Record<string, string> = { recurring_theme: "Recurring themes", recurring_question: "Questions you return to", framework: "Frameworks you reason with", sustained_curiosity: "Sustained curiosity", emerging_interest: "Emerging interests" };
const HEAT = ["transparent", "#d3dbe7", "#a3b4cc", "#6580a5", "#2f4a73"];

export default async function Profile() {
  const { db } = await requirePage();
  const [items, entries, found, { subjects }] = await Promise.all([loadItems(db), loadEntries(db), getInsights(db, ["profile"]), getSettings(db)]);
  if (!items.length && !entries.length) return <><PageHeader title="Intellectual profile" /><Empty action={<Link href="/library/new" className="btn btn-primary">Add to library</Link>}>This page describes your reading and interests, so it needs some to describe. It fills in as you add works and notes.</Empty></>;

  const months = lastMonths(12);
  const active = (i: (typeof items)[number]) => (i.finished_on ?? i.started_on ?? i.created_at).slice(0, 7);
  const bySubject = tally(items.map((i) => i.subject));
  const rows = bySubject.slice(0, 9).map((s) => ({ ...s, cells: months.map((m) => items.filter((i) => i.subject?.toLowerCase() === s.label.toLowerCase() && active(i) === m).length) }));
  const peak = Math.max(1, ...rows.flatMap((r) => r.cells));
  const all = themes(items, entries), lasting = sustained(all).slice(0, 8), fresh = emerging(all).slice(0, 8);
  const untouched = subjects.filter((s) => !bySubject.some((b) => b.label.toLowerCase() === s.toLowerCase()));
  const finished = months.map((m) => ({ label: monthLabel(m), n: items.filter((i) => i.finished_on?.startsWith(m)).length }));

  return (
    <>
      <PageHeader title="Intellectual profile" intro="What you have been reading and thinking about. These counts show attention, not expertise: reading often about a subject is not the same as knowing it." />
      <div className="space-y-12">
        <div className="grid gap-x-14 gap-y-11 lg:grid-cols-2">
          <Section title="Subjects"><BarList data={bySubject} noun="works" head="Subject" />{untouched.length > 0 && <p className="mt-3 text-sm text-ink-2">Nothing yet on {untouched.join(", ").replace(/, ([^,]*)$/, " or $1")}. <Link className="link" href="/settings#subjects">Edit subjects</Link></p>}</Section>
          <Section title="Kinds of material"><BarList data={tally(items.map((i) => CATEGORIES[i.category]))} noun="works" head="Kind" /></Section>
          <Section title="Authors"><BarList data={tally(items.flatMap((i) => i.authors))} noun="works" head="Author" max={8} /></Section>
          <Section title="Publications"><BarList data={tally(items.map((i) => i.publisher))} noun="works" head="Publication" max={8} />{!items.some((i) => i.publisher) && <p className="text-ink-3">No publishers recorded.</p>}</Section>
        </div>

        <Section title="How your reading has shifted" aside="By month finished, or else started or added">
          <div className="relative overflow-x-auto"><table className="w-full min-w-[720px] table-fixed text-sm">
            <thead><tr><th className="w-52 text-left font-medium text-ink-2">Subject</th>{months.map((m) => <th key={m} className="pb-1.5 text-center font-normal text-ink-3" title={monthLabel(m, true)}>{monthLabel(m)}</th>)}</tr></thead>
            <tbody>{rows.map((r) => <tr key={r.label}><th scope="row" className="py-1 pr-3 text-left font-normal">{r.label}</th>{r.cells.map((n, i) => { const s = n === 0 ? 0 : Math.max(1, Math.ceil((n / peak) * 4)); return <td key={i} className="p-0.5"><div className="grid h-8 place-items-center rounded-[3px] border border-line text-xs" style={{ background: HEAT[s], color: s > 2 ? "#fff" : "#23272e", borderColor: s ? "transparent" : undefined }} title={`${r.label}, ${monthLabel(months[i], true)}: ${n}`}>{n || <span className="sr-only">0</span>}</div></td>; })}</tr>)}</tbody>
          </table></div>
        </Section>

        <div className="grid gap-x-14 gap-y-11 lg:grid-cols-2">
          <Section title="Works finished each month"><MonthColumns data={finished} noun="works" /></Section>
          <Section title="Themes over time" aside="Counted from your tags and topics">
            <h3>Sustained</h3><p className="mb-2 text-sm text-ink-2">Present in at least three different months</p>
            {lasting.length ? <ul className="divide-y divide-line border-y border-line text-sm">{lasting.map((t) => <li key={t.label} className="flex justify-between gap-4 py-1.5"><Link className="hover:underline" href={`/commonplace?tag=${encodeURIComponent(t.label)}`}>{t.label}</Link><span className="text-ink-2">{plural(t.n, "record")} across {plural(t.months, "month")}</span></li>)}</ul> : <p className="text-sm text-ink-3">None yet.</p>}
            <h3 className="mt-5">Emerging</h3><p className="mb-2 text-sm text-ink-2">First appeared in the past 60 days, at least twice</p>
            {fresh.length ? <div className="flex flex-wrap gap-2">{fresh.map((t) => <span key={t.label} className="text-sm"><Tag href={`/commonplace?tag=${encodeURIComponent(t.label)}`}>{t.label}</Tag> <span className="text-ink-3">since {fmtDate(t.first)}</span></span>)}</div> : <p className="text-sm text-ink-3">None at the moment.</p>}
          </Section>
        </div>

        <Section title="Reading your notes more closely">
          <div className="mb-5 flex flex-wrap items-center gap-4"><AiButton task="profile" label={found.length ? "Look again" : "Find themes and frameworks"} busy="Reading your notes" configured={aiConfigured()} /></div>
          {found.length ? <div className="space-y-8">{Object.entries(ASPECTS).map(([k, label]) => { const list = found.filter((f: Insight) => f.payload.aspect === k); return list.length ? <div key={k}><h3 className="mb-3">{label}</h3><div className="space-y-3">{list.map((i) => <InsightCard key={i.id} i={i} />)}</div></div> : null; })}</div>
            : <Notice>AI can look for themes, recurring questions and theoretical frameworks in your notes. Each finding quotes the notes it rests on.</Notice>}
        </Section>
      </div>
    </>
  );
}
