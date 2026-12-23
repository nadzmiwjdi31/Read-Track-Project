import Link from "next/link";
import { ANALYSIS_SECTIONS, type AnalysisSection } from "@/lib/constants";
import type { Analysis, Evidence } from "@/lib/types";
import { Section, StrengthMark, evidenceHref, evidencePlace, fmtDate, EvidenceList } from "./ui";
import { SaveQuote } from "./save-quote";

const Src = ({ e }: { e: Evidence | null }) => e
  ? <p className="mt-2 text-sm"><span className="font-serif text-base text-ink">“{e.quote}”</span> <Link href={evidenceHref(e)} className="link text-ink-2">{evidencePlace(e) || "Open passage"}</Link></p>
  : <p className="mt-2 text-sm text-inferred">No matching passage was found for this point. Treat it with caution.</p>;

/* eslint-disable @typescript-eslint/no-explicit-any */
const BODY: Record<AnalysisSection, (c: any, saved: Set<string>) => React.ReactNode> = {
  summary: (c) => <div className="prose-ms"><p className="font-serif text-xl leading-snug">{c.central_claim}</p>{String(c.overview).split(/\n{2,}/).map((p: string, i: number) => <p key={i}>{p}</p>)}{c.audience && <p className="text-ink-2">Written for: {c.audience}</p>}</div>,
  arguments: (c) => <List>{c.map((a: any, i: number) => <li key={i}><h3>{a.claim}</h3><p className="mt-1">{a.reasoning}</p><p className="mt-1 text-ink-2">{a.evidence_quality}</p><Src e={a.evidence} /></li>)}</List>,
  concepts: (c) => <List>{c.map((a: any, i: number) => <li key={i}><h3>{a.term}</h3><p className="mt-1">{a.explanation}</p><p className="mt-1 text-ink-2">{a.use}</p><Src e={a.evidence} /></li>)}</List>,
  quotations: (c, saved) => <List>{c.map((a: any, i: number) => <li key={i}><p className="quote">“{a.evidence.quote}”</p><p className="mt-1.5 text-ink-2">{a.significance}</p><p className="mt-1.5 flex flex-wrap items-center gap-3 text-sm"><Link href={evidenceHref(a.evidence)} className="link">{evidencePlace(a.evidence) || "Open passage"}</Link><SaveQuote evidence={a.evidence} saved={saved.has(a.evidence.quote)} /></p></li>)}</List>,
  assumptions: (c) => <List>{c.map((a: any, i: number) => <li key={i}><h3>{a.assumption}</h3><p className="mt-1">{a.why_it_matters}</p><p className="mt-1 text-sm text-ink-3">{a.stated ? "Stated by the author" : "Implied, as the AI reads it"}</p><Src e={a.evidence} /></li>)}</List>,
  methodology: (c) => <div className="max-w-[70ch] space-y-3"><p>{c.approach}</p><p className="text-ink-2">{c.sources_used}</p><Src e={c.evidence} />{c.limitations.length > 0 && <><h3 className="pt-2">Limitations</h3><ul className="list-disc space-y-1 pl-5">{c.limitations.map((l: any, i: number) => <li key={i}>{l.limitation} <span className="text-sm text-ink-3">({l.acknowledged ? "acknowledged by the author" : "not acknowledged in the text"})</span></li>)}</ul></>}</div>,
  questions: (c) => <List>{c.map((a: any, i: number) => <li key={i}><p className="font-serif text-lg">{a.question}</p><p className="mt-1 text-sm text-ink-2">{a.purpose}</p></li>)}</List>,
  connections: (c) => c.length === 0 ? <p className="text-ink-2">No well-supported connection was found.</p> : <List>{c.map((a: any, i: number) => <li key={i}><h3>{a.relation} <Link className="link" href={evidenceHref({ ...a.target, item_id: a.target.id })}>{a.target.label}</Link></h3><p className="mt-1">{a.explanation}</p><div className="mt-2"><EvidenceList items={a.evidence} compact /></div><div className="mt-2"><StrengthMark value={a.strength} /></div></li>)}</List>,
};
const List = ({ children }: { children: React.ReactNode }) => <ul className="max-w-[74ch] space-y-6">{children}</ul>;

export function AnalysisView({ rows, saved }: { rows: Analysis[]; saved: Set<string> }) {
  const order = Object.keys(ANALYSIS_SECTIONS) as AnalysisSection[];
  return (
    <div className="space-y-11">
      {order.flatMap((s) => rows.filter((r) => r.section === s)).map((r) => {
        const range = (r.coverage as { range?: { from: number; to: number } | null }).range;
        const { chunks = 0, total = 0, dropped = 0 } = r.coverage;
        return (
          <Section key={r.id} id={r.section} title={ANALYSIS_SECTIONS[r.section]} aside={<>Written by AI, {fmtDate(r.created_at)}</>}>
            {BODY[r.section](r.content, saved)}
            {(chunks < total || dropped > 0) && <p className="mt-4 text-sm text-ink-3">{range ? `Covers PDF pages ${range.from} to ${range.to} only. ` : chunks < total ? `Based on ${chunks} of ${total} passages. ` : ""}{dropped > 0 && `${dropped} ${dropped === 1 ? "quotation" : "quotations"} could not be found word for word in the text and ${dropped === 1 ? "was" : "were"} removed.`}</p>}
          </Section>
        );
      })}
    </div>
  );
}
