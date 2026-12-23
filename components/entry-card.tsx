import Link from "next/link";
import { ENTRY_KINDS } from "@/lib/constants";
import type { EntryWithItem } from "@/lib/types";
import { DemoTag, Tag, fmtDate } from "./ui";

export function EntryCard({ e, clamp = true, showSource = true }: { e: EntryWithItem; clamp?: boolean; showSource?: boolean }) {
  const quoted = e.kind === "quotation" || e.kind === "passage";
  return (
    <article className="py-5">
      <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
        <span>{ENTRY_KINDS[e.kind]}</span><time dateTime={e.entry_date}>{fmtDate(e.entry_date)}</time>{e.kind === "question" && <span>{e.resolved ? "Answered" : "Open"}</span>}{e.is_demo && <DemoTag />}
      </div>
      <Link href={`/commonplace/${e.id}`} className="group block">
        {e.title && <h3 className="font-serif text-xl leading-snug font-medium group-hover:underline group-hover:decoration-line-2 group-hover:underline-offset-4">{e.title}</h3>}
        <p className={`${quoted ? "quote" : ""} ${e.title ? "mt-1" : ""} ${clamp ? "line-clamp-5" : ""} max-w-[70ch] whitespace-pre-line`}>{quoted ? `“${e.body.replace(/^[“"]|[”"]$/g, "")}”` : e.body}</p>
      </Link>
      {e.open_questions && <p className="mt-2 max-w-[70ch] text-ink-2">Still open: {e.open_questions}</p>}
      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-sm">
        {showSource && e.item && <Link href={`/library/${e.item.id}`} className="link mr-1 text-ink-2">{e.item.title}{e.page_ref ? `, ${e.page_ref}` : ""}</Link>}
        {!showSource && e.page_ref && <span className="mr-1 text-ink-2">{e.page_ref}</span>}
        {[...new Set([e.topic, ...e.tags].filter((t): t is string => Boolean(t)))].map((t) => <Tag key={t} href={`/commonplace?tag=${encodeURIComponent(t)}`}>{t}</Tag>)}
      </div>
    </article>
  );
}
