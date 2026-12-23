import Link from "next/link";
import clsx from "clsx";
import { FlaskConical, Star } from "lucide-react";
import type { Evidence, Item, Strength, Verification } from "@/lib/types";
import { CATEGORIES } from "@/lib/constants";

export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d.length === 10 ? `${d}T00:00:00Z` : d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
export const fmtYear = (i: { publication_year: number | null }) => (i.publication_year === null ? "" : i.publication_year < 0 ? `${-i.publication_year} BCE` : String(i.publication_year));
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

export function PageHeader({ title, children, intro }: { title: React.ReactNode; intro?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="min-w-0">
        <h1>{title}</h1>
        {intro && <p className="mt-2 max-w-[68ch] text-ink-2">{intro}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Section({ title, aside, children, className, id }: { title: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={clsx("scroll-mt-6", className)}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2>{title}</h2>
        {aside && <div className="text-sm text-ink-2">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-sheet/60 px-5 py-6 text-ink-2">
      <div className="max-w-[62ch]">{children}</div>
      {action && <div className="mt-4 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "plain", children }: { tone?: "plain" | "bad" | "inferred"; children: React.ReactNode }) {
  return (
    <div role={tone === "bad" ? "alert" : undefined} className={clsx("rounded-md border px-3.5 py-2.5 text-sm", tone === "bad" ? "border-bad/30 bg-bad-wash text-bad" : tone === "inferred" ? "border-dashed border-inferred-line bg-inferred-wash text-inferred" : "border-line bg-rail/60 text-ink-2")}>
      {children}
    </div>
  );
}

export function Tag({ children, href }: { children: React.ReactNode; href?: string }) {
  const c = "inline-block rounded-[4px] bg-rail px-1.5 py-0.5 text-xs text-ink-2";
  return href ? <Link href={href} className={clsx(c, "transition-colors hover:bg-line hover:text-ink")}>{children}</Link> : <span className={c}>{children}</span>;
}

export const DemoTag = () => (
  <span className="inline-flex items-center gap-1 rounded-[4px] border border-line-2 px-1.5 py-px text-xs font-medium text-ink-2" title="Part of the demonstration library. Remove it in Settings.">
    <FlaskConical size={11} aria-hidden /> Demo
  </span>
);

export const InferredTag = ({ children = "Inferred by AI" }: { children?: React.ReactNode }) => (
  <span className="inline-block rounded-[4px] border border-dashed border-inferred-line px-1.5 py-px text-xs font-medium text-inferred">{children}</span>
);

const STRENGTH: Record<Strength, string> = { weak: "Weak evidence", moderate: "Moderate evidence", strong: "Strong evidence" };
export function StrengthMark({ value }: { value: Strength }) {
  const n = { weak: 1, moderate: 2, strong: 3 }[value];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">
      <span className="flex gap-0.5" aria-hidden>{[1, 2, 3].map((i) => <span key={i} className={clsx("h-1.5 w-3 rounded-[2px]", i <= n ? "bg-navy" : "bg-line")} />)}</span>
      {STRENGTH[value]}
    </span>
  );
}

export const evidenceHref = (e: Pick<Evidence, "type" | "id" | "item_id">) =>
  e.type === "entry" ? `/commonplace/${e.id}` : e.type === "chunk" ? `/library/${e.item_id}?tab=text&passage=${e.id}` : `/library/${e.id}`;
export const evidencePlace = (e: Pick<Evidence, "page" | "locator" | "date">) => [e.page ? `PDF p. ${e.page}` : e.locator, e.date && fmtDate(e.date)].filter(Boolean).join(", ");

export function EvidenceList({ items, compact }: { items: Evidence[]; compact?: boolean }) {
  if (!items.length) return null;
  return (
    <ul className={compact ? "space-y-2" : "space-y-3"}>
      {items.map((e, i) => (
        <li key={i} className="text-sm">
          <span className="font-serif text-base leading-snug text-ink">“{e.quote.replace(/^[“"]|[”"]$/g, "")}”</span>{" "}
          <Link href={evidenceHref(e)} className="link text-ink-2">{e.label}{evidencePlace(e) && !/ of \d+ \w+ \d{4}$/.test(e.label) ? `, ${evidencePlace(e)}` : ""}</Link>
        </li>
      ))}
    </ul>
  );
}

export function VerificationNote({ v }: { v: Verification | null | undefined }) {
  if (!v) return null;
  if (v.status === "found") return <span className="text-xs text-good">Found on <a className="underline underline-offset-2" href={v.url} target="_blank" rel="noreferrer">{v.source}</a>{v.matched ? `: ${v.matched}` : ""}</span>;
  return <span className="text-xs text-inferred">{v.status === "not_found" ? "Not found on Open Library or Crossref. Check that it exists before looking for it." : "Not checked against a catalogue. Confirm that it exists."}</span>;
}

/** Typographic covers use a small set of quiet tones, chosen by title so a work always looks the same. */
const TONES = ["#1d3150", "#3c4450", "#5b6470", "#2b3f3d", "#4a3f45", "#6d6a5f"];
export function Cover({ item, className }: { item: Pick<Item, "id" | "title" | "authors" | "cover_url" | "cover_path" | "category">; className?: string }) {
  const src = item.cover_path ? `/api/documents/${item.id}/file?cover=1` : item.cover_url;
  const tone = TONES[[...item.title].reduce((h, c) => (h * 31 + c.codePointAt(0)!) >>> 0, 7) % TONES.length];
  return (
    <div className={clsx("relative aspect-[2/3] overflow-hidden rounded-[3px] shadow-[0_1px_2px_rgb(35_39_46/0.18),0_5px_12px_-6px_rgb(35_39_46/0.32)]", className)} style={{ background: tone }}>
      <div className="flex h-full flex-col justify-between p-[9%] text-white" aria-hidden>
        <span className="line-clamp-6 font-serif text-[1.02em] leading-[1.15] [overflow-wrap:anywhere]">{item.title}</span>
        <span className="line-clamp-2 text-[0.72em] leading-tight text-white/85">{item.authors.join(", ") || CATEGORIES[item.category]}</span>
      </div>
      {/* The typographic cover stays underneath, so a missing remote image leaves something readable. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
    </div>
  );
}

export function Rating({ value }: { value: number | null }) {
  if (!value) return null;
  return <span className="inline-flex gap-px align-middle text-navy" role="img" aria-label={`Rated ${value} out of 5`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} size={13} fill={n <= value ? "currentColor" : "none"} strokeWidth={1.5} className={n <= value ? "" : "text-line-2"} />)}</span>;
}

export const Progress = ({ value }: { value: number }) => (
  <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label="Reading progress"><div className="h-full rounded-full bg-navy" style={{ width: `${value}%` }} /></div>
);

export function Tabs({ tabs, current }: { tabs: { id: string; label: React.ReactNode; href: string }[]; current: string }) {
  return (
    <nav className="mb-6 flex gap-5 overflow-x-auto border-b border-line" aria-label="Views">
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} scroll={false} aria-current={t.id === current ? "page" : undefined}
          className={clsx("-mb-px border-b-2 pt-1 pb-2 text-sm whitespace-nowrap transition-colors", t.id === current ? "border-navy font-semibold text-ink" : "border-transparent text-ink-2 hover:text-ink")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
