import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CATEGORIES, ENTRY_KINDS } from "@/lib/constants";
import { deleteItem } from "@/lib/actions";
import { ENTRY_COLS, ITEM_COLS } from "@/lib/ai/corpus";
import { isUuid, one, type SP } from "@/lib/data";
import { aiConfigured } from "@/lib/env";
import { linksOf, linkTargets } from "@/lib/links";
import { must, requirePage, type DB } from "@/lib/supabase/server";
import type { Analysis, ChatMessage, Chunk, EntryWithItem, Item } from "@/lib/types";
import { AnalysisView } from "@/components/analysis";
import { Chat } from "@/components/chat";
import { ConfirmButton } from "@/components/client";
import { EntryCard } from "@/components/entry-card";
import { AnalysisRunner, AttachFile, PassageList, ReadingControls } from "@/components/item-tools";
import { AddLink, LinkCard } from "@/components/links";
import { Cover, DemoTag, Empty, Notice, Section, Tabs, Tag, fmtDate, fmtYear } from "@/components/ui";

const getItem = async (db: DB, id: string) => (isUuid(id) ? (must(await db.from("items").select(ITEM_COLS).eq("id", id).maybeSingle()) as unknown as Item | null) : null);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { db } = await requirePage();
  return { title: (await getItem(db, (await params).id))?.title ?? "Library" };
}

export default async function ItemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { db, user } = await requirePage();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const item = await getItem(db, id);
  if (!item) notFound();
  const tab = one(sp.tab) || "overview";
  const meta: [string, React.ReactNode][] = [
    ["Type", CATEGORIES[item.category]], ["Publisher", item.publisher], ["Published", item.publication_date && (item.publication_date.length > 4 && !item.publication_date.startsWith("-") ? (item.publication_date.length === 10 ? fmtDate(item.publication_date) : item.publication_date) : fmtYear(item))],
    ["Subject", item.subject && <Link className="link" href={`/library?subject=${encodeURIComponent(item.subject)}`}>{item.subject}</Link>], ["Region", item.source_region], ["Perspective", item.perspective], ["ISBN", item.isbn], ["DOI", item.doi && <a className="link" href={`https://doi.org/${item.doi}`}>{item.doi}</a>],
    ["Added", fmtDate(item.created_at)], ["Started", item.started_on && fmtDate(item.started_on)], ["Finished", item.finished_on && fmtDate(item.finished_on)],
  ];
  const at = (t: string) => `/library/${id}${t === "overview" ? "" : `?tab=${t}`}`;

  return (
    <>
      <div className="mb-8 grid gap-x-9 gap-y-6 sm:grid-cols-[150px_1fr]">
        <Cover item={item} className="w-[150px] self-start" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0"><h1>{item.title}</h1>
              {item.authors.length > 0 && <p className="mt-1.5 text-lg text-ink-2">{item.authors.map((a, i) => <span key={a}>{i > 0 && ", "}<Link className="hover:underline" href={`/library?author=${encodeURIComponent(a)}`}>{a}</Link></span>)}</p>}</div>
            <div className="flex flex-wrap items-center gap-1">{item.is_demo && <DemoTag />}<Link href={`/library/${id}/edit`} className="btn btn-plain">Edit</Link><ConfirmButton label="Delete" confirm="Delete this entry and its file" action={deleteItem.bind(null, id)} onDone="/library" /></div>
          </div>
          <div className="mt-4"><ReadingControls id={id} status={item.status} progress={item.progress} rating={item.rating} /></div>
          <dl className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-x-6 gap-y-3 border-t border-line pt-4 text-sm">{meta.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-ink-3">{k}</dt><dd className="[overflow-wrap:anywhere]">{v}</dd></div>)}</dl>
          <div className="mt-4 flex flex-wrap items-center gap-2">{item.tags.map((t) => <Tag key={t} href={`/library?tag=${encodeURIComponent(t)}`}>{t}</Tag>)}</div>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            {item.file_path && <a className="btn btn-plain" href={`/api/documents/${id}/file`} target="_blank" rel="noreferrer">Open file</a>}{item.url && <a className="btn btn-plain" href={item.url} target="_blank" rel="noreferrer">Open link</a>}
            <AttachFile id={id} userId={user.id} hasFile={Boolean(item.file_path)} failed={item.doc_status !== "ready"} />
          </div>
        </div>
      </div>
      {item.doc_status === "failed" && <div className="mb-6"><Notice tone="bad">The file could not be read. {item.doc_error}</Notice></div>}
      {item.doc_status === "no_text" && <div className="mb-6"><Notice>{item.file_path ? "This file has no text layer, which usually means it is a scan. You can open it, but it cannot be searched or analysed until it has been through OCR." : "No readable article text was found at this link. Attach a PDF to search and analyse it."}</Notice></div>}

      <Tabs current={tab} tabs={[{ id: "overview", label: "Notes and quotations", href: at("overview") }, { id: "analysis", label: "Reading assistant", href: at("analysis") }, { id: "chat", label: "Ask", href: at("chat") }, { id: "text", label: "Text", href: at("text") }]} />
      {tab === "analysis" ? <AnalysisTab db={db} item={item} /> : tab === "chat" ? <ChatTab db={db} item={item} /> : tab === "text" ? <TextTab db={db} item={item} passage={one(sp.passage)} from={Number(one(sp.from)) || 0} /> : <Overview db={db} item={item} />}
    </>
  );
}

async function Overview({ db, item }: { db: DB; item: Item }) {
  const [entries, links, targets] = await Promise.all([db.from("entries").select(ENTRY_COLS).eq("item_id", item.id).order("entry_date", { ascending: false }), linksOf(db, "item", item.id), linkTargets(db, item.id)]);
  const list = must(entries) as unknown as EntryWithItem[];
  const quotes = list.filter((e) => e.kind === "quotation" || e.kind === "passage"), notes = list.filter((e) => !quotes.includes(e));
  const add = (kind: string) => `/commonplace/new?source=${item.id}&kind=${kind}`;
  return (
    <div className="space-y-11">
      <div className="grid gap-9 md:grid-cols-2">
        {([["Main arguments", item.main_arguments, "Record the main arguments in your own words."], ["Your notes", item.notes, "Nothing noted yet."]] as const).map(([t, v, none]) => <Section key={t} title={t}>{v ? <div className="prose-ms whitespace-pre-line">{v}</div> : <p className="text-ink-3">{none} <Link className="link" href={`/library/${item.id}/edit`}>Write</Link></p>}</Section>)}
      </div>
      <Section title="Key quotations" aside={<Link className="link" href={add("quotation")}>Add a quotation</Link>}>{quotes.length ? <div className="divide-y divide-line border-y border-line">{quotes.map((e) => <EntryCard key={e.id} e={e} showSource={false} />)}</div> : <p className="text-ink-3">No quotations saved from this work.</p>}</Section>
      <Section title="What you wrote about it" aside={<Link className="link" href={add("reflection")}>Add a note</Link>}>{notes.length ? <div className="divide-y divide-line border-y border-line">{notes.map((e) => <EntryCard key={e.id} e={e} showSource={false} />)}</div> : <p className="text-ink-3">{`No ${ENTRY_KINDS.reflection.toLowerCase()}s, questions or opinions are linked to this work.`}</p>}</Section>
      <Section title="Related materials"><div className="space-y-3">{links.length > 0 && <ul className="space-y-3">{links.map((l) => <LinkCard key={l.id} l={l} />)}</ul>}<AddLink from={{ type: "item", id: item.id }} targets={targets} /></div></Section>
    </div>
  );
}

const NoText = ({ item }: { item: Item }) => <Empty>There is no text here to work with. {item.file_path ? "The attached file could not be read." : "Attach a PDF, EPUB or Word file above, and its text will appear here."}</Empty>;

async function AnalysisTab({ db, item }: { db: DB; item: Item }) {
  if (!item.doc_chars) return <NoText item={item} />;
  const rows = must(await db.from("analyses").select("*").eq("item_id", item.id)) as Analysis[];
  const kept = must(await db.from("entries").select("body").eq("item_id", item.id).in("kind", ["quotation", "passage"])) as { body: string }[];
  return <div className="space-y-9"><AnalysisRunner key={rows.map((r) => r.id).join()} itemId={item.id} done={rows.map((r) => r.section)} configured={aiConfigured()} pages={item.doc_pages} tokens={item.doc_chars / 4} /><AnalysisView rows={rows} saved={new Set(kept.map((k) => k.body))} /></div>;
}

async function ChatTab({ db, item }: { db: DB; item: Item }) {
  const { data: chat } = await db.from("chats").select("id").eq("item_id", item.id).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  const messages = chat ? (must(await db.from("messages").select("*").eq("chat_id", chat.id).order("created_at")) as ChatMessage[]) : [];
  return (
    <>{!item.doc_chars && <div className="mb-5"><Notice>The text of this work is not available, so answers can draw only on your notes and the rest of your library.</Notice></div>}
      <Chat key={item.id} chatId={chat?.id ?? null} itemId={item.id} initial={messages} configured={aiConfigured()} long={(item.doc_chars ?? 0) > 120_000}
        examples={["What is the author’s central argument?", "What evidence supports this position?", "What are the weaknesses in this argument?", "How does this compare with other authors in my library?", "What should I pay attention to when reading this?"]} /></>
  );
}

const PAGE = 24;
async function TextTab({ db, item, passage, from }: { db: DB; item: Item; passage: string; from: number }) {
  if (!item.doc_chars) return <NoText item={item} />;
  let start = Math.max(0, from);
  if (isUuid(passage)) {
    const { data } = await db.from("chunks").select("idx").eq("id", passage).eq("item_id", item.id).maybeSingle();
    if (data) start = Math.max(0, data.idx - 3);
  }
  const [chunks, count, terms] = await Promise.all([
    db.from("chunks").select("id, item_id, idx, page, locator, content").eq("item_id", item.id).gte("idx", start).order("idx").limit(PAGE),
    db.from("chunks").select("id", { count: "exact", head: true }).eq("item_id", item.id), db.from("entries").select("topic, tags").limit(1000),
  ]);
  const total = count.count ?? 0, list = must(chunks) as Chunk[];
  const t = (terms.data ?? []) as { topic: string | null; tags: string[] }[];
  const nav = (
    <div className="flex items-center justify-between gap-4 text-sm text-ink-2"><span>Passages {start + 1} to {Math.min(total, start + PAGE)} of {total}</span>
      <span className="flex gap-2">{start > 0 && <Link className="btn btn-plain" href={`/library/${item.id}?tab=text&from=${Math.max(0, start - PAGE)}`}>Earlier</Link>}{start + PAGE < total && <Link className="btn btn-plain" href={`/library/${item.id}?tab=text&from=${start + PAGE}`}>Later</Link>}</span></div>
  );
  return <div className="space-y-5">{nav}<PassageList chunks={list} itemId={item.id} title={item.title} highlight={passage || undefined} topics={[...new Set(t.map((x) => x.topic).filter((x): x is string => Boolean(x)))]} tags={[...new Set(t.flatMap((x) => x.tags))]} />{nav}</div>;
}
