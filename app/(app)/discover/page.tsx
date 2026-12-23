import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { deleteObjective } from "@/lib/actions";
import { getInsights, one, type SP } from "@/lib/data";
import { aiConfigured } from "@/lib/env";
import { must, requirePage } from "@/lib/supabase/server";
import type { Objective, ObjectiveStep } from "@/lib/types";
import { AiButton, ConfirmButton } from "@/components/client";
import { AddWorkButton, DismissButton, ObjectiveForm, StepCheck, StepDelete, StepForm } from "@/components/work-buttons";
import { DemoTag, Empty, EvidenceList, PageHeader, Progress, Section, Tabs, VerificationNote } from "@/components/ui";

export const metadata: Metadata = { title: "Discovery" };

export default async function Discover({ searchParams }: { searchParams: SP }) {
  const { db } = await requirePage();
  const sp = await searchParams;
  const tab = one(sp.tab) === "objectives" ? "objectives" : "reading";
  return (
    <>
      <PageHeader title="Discovery" />
      <Tabs current={tab} tabs={[{ id: "reading", label: "Recommended reading", href: "/discover" }, { id: "objectives", label: "Learning objectives", href: "/discover?tab=objectives" }]} />
      {tab === "reading" ? <Reading /> : <Objectives pick={one(sp.objective)} />}
    </>
  );

  async function Reading() {
    const recs = (await getInsights(db, ["recommendation"])).filter((r) => r.status === "active");
    return (
      <div className="space-y-6">
        <p className="max-w-[72ch] text-ink-2">Recommendations start from your reading, open questions and stated positions, and at least some should disagree with you. Language models sometimes invent titles, so each one is checked against Open Library and Crossref and the result is shown.</p>
        <AiButton primary={!recs.length} task="recommend" label={recs.length ? "Suggest different works" : "Recommend reading"} busy="Choosing works" configured={aiConfigured()} />
        {recs.length ? (
          <ul className="space-y-4">{recs.map((r) => (
            <li key={r.id} className="inferred px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0 flex-1 basis-96"><h2>{r.title}</h2><p className="text-ink-2">{r.payload.author}{r.payload.year && `, ${r.payload.year}`}</p><p className="mt-1 text-sm font-semibold">{r.payload.reason}</p></div><div className="flex items-start gap-1"><AddWorkButton work={{ title: r.title, author: r.payload.author, year: r.payload.year, type: r.payload.type }} insightId={r.id} /><DismissButton id={r.id} /></div></div>
              <p className="mt-2 max-w-[74ch]">{r.body}</p><div className="mt-3"><p className="mb-1.5 text-sm text-ink-2">Prompted by</p><EvidenceList items={r.evidence} compact /></div><p className="mt-3"><VerificationNote v={r.payload.verification} /></p>
            </li>))}</ul>
        ) : <Empty>No recommendations yet.</Empty>}
      </div>
    );
  }

  async function Objectives({ pick }: { pick: string }) {
    const list = must(await db.from("objectives").select("*").order("created_at", { ascending: false })) as Objective[];
    const steps = must(await db.from("objective_steps").select("*").order("position").limit(1000)) as ObjectiveStep[];
    const cur = list.find((o) => o.id === pick) ?? list[0];
    const mine = cur ? steps.filter((s) => s.objective_id === cur.id) : [];
    const stages = [...new Set(mine.map((s) => s.stage ?? ""))];
    return (
      <div className="space-y-10">
        <ObjectiveForm configured={aiConfigured()} />
        {cur && (
          <div className={clsx("grid gap-x-12 gap-y-8", list.length > 1 && "lg:grid-cols-[1fr_250px]")}>
            <div className="min-w-0 space-y-7">
              <div><div className="flex flex-wrap items-start justify-between gap-3"><h2 className="text-2xl">{cur.title}</h2><span className="flex items-center gap-2">{cur.is_demo && <DemoTag />}<ConfirmButton label="Delete" confirm="Delete this objective" action={deleteObjective.bind(null, cur.id)} onDone="/discover?tab=objectives" /></span></div>
                {(cur.overview ?? cur.description) && <p className="mt-2 max-w-[70ch] text-ink-2">{cur.overview ?? cur.description}</p>}
                {mine.length > 0 && <div className="mt-4 flex max-w-md items-center gap-3 text-sm text-ink-2"><div className="flex-1"><Progress value={Math.round((mine.filter((s) => s.done).length / mine.length) * 100)} /></div>{mine.filter((s) => s.done).length} of {mine.length} done</div>}</div>
              {stages.map((stage) => (
                <Section key={stage} title={stage || "Steps"}>
                  <ol className="divide-y divide-line border-y border-line">{mine.filter((s) => (s.stage ?? "") === stage).map((s) => (
                    <li key={s.id} className="flex items-start gap-3.5 py-3"><StepCheck id={s.id} done={s.done} label={s.title} />
                      <div className="min-w-0 flex-1"><p className={clsx(s.kind === "question" && "font-serif text-lg", s.done && "text-ink-3")}>{s.item_id ? <Link className="link font-medium" href={`/library/${s.item_id}`}>{s.title}</Link> : <span className={s.kind === "question" ? "" : "font-medium"}>{s.title}</span>}{s.author && <span className="text-ink-2">, {s.author}{s.year && ` (${s.year})`}</span>}</p>{s.why && <p className="max-w-[68ch] text-sm text-ink-2">{s.why}</p>}{!s.item_id && <VerificationNote v={s.verification} />}</div>
                      {s.kind === "question" ? <Link className="btn btn-quiet" href={`/commonplace/new?kind=question&topic=${encodeURIComponent(cur.title.slice(0, 100))}`}>Write about it</Link> : !s.item_id && <AddWorkButton work={{ title: s.title, author: s.author, year: s.year, type: s.kind }} stepId={s.id} />}<StepDelete id={s.id} /></li>))}</ol>
                </Section>))}
              <StepForm objectiveId={cur.id} />
            </div>
            {list.length > 1 && <aside><h2 className="mb-2 text-lg">All objectives</h2><ul className="divide-y divide-line border-y border-line text-sm">{list.map((o) => <li key={o.id} className="py-2"><Link className={clsx("hover:underline", o.id === cur.id && "font-semibold")} href={`/discover?tab=objectives&objective=${o.id}`}>{o.title}</Link></li>)}</ul></aside>}
          </div>
        )}
      </div>
    );
  }
}
