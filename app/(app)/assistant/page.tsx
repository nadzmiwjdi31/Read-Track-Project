import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { deleteChat } from "@/lib/actions";
import { isUuid, one, type SP } from "@/lib/data";
import { aiConfigured } from "@/lib/env";
import { must, requirePage } from "@/lib/supabase/server";
import type { ChatMessage } from "@/lib/types";
import { Chat } from "@/components/chat";
import { ConfirmButton } from "@/components/client";
import { PageHeader, fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Assistant" };

const EXAMPLES = ["What are my accumulated thoughts on democracy?", "Which authors have I read on political authority, and where do they disagree?", "Find all my notes concerning Malaysian political development.", "Identify contradictions in my previous reflections.", "What important perspectives have I not explored?", "Recommend five books that challenge my existing assumptions."];

export default async function Assistant({ searchParams }: { searchParams: SP }) {
  const { db } = await requirePage();
  const id = one((await searchParams).chat);
  const [chats, messages] = await Promise.all([
    db.from("chats").select("id, title, updated_at").is("item_id", null).order("updated_at", { ascending: false }).limit(40),
    isUuid(id) ? db.from("messages").select("*").eq("chat_id", id).order("created_at") : { data: [], error: null },
  ]);
  const list = must(chats) as { id: string; title: string; updated_at: string }[], history = must(messages) as ChatMessage[];
  const known = list.some((c) => c.id === id) || history.length > 0;
  return (
    <>
      <PageHeader title="Assistant" intro="Answers come from your own library and notes first, with a link to each record used. Anything from general knowledge is set apart.">{id && <Link href="/assistant" className="btn btn-primary">New conversation</Link>}</PageHeader>
      <div className="grid gap-x-12 gap-y-9 lg:grid-cols-[1fr_250px]">
        <Chat key={known ? id : "new"} chatId={known ? id : null} itemId={null} initial={history} examples={EXAMPLES} configured={aiConfigured()} />
        <aside>{list.length > 0 && <><h2 className="mb-2 text-lg">Earlier conversations</h2><ul className="divide-y divide-line border-y border-line text-sm">{list.map((c) => <li key={c.id} className="flex items-start justify-between gap-1 py-2"><Link href={`/assistant?chat=${c.id}`} className={clsx("min-w-0 hover:underline", c.id === id && "font-semibold")}><span className="line-clamp-2">{c.title}</span><span className="text-xs text-ink-3">{fmtDate(c.updated_at)}</span></Link><ConfirmButton iconOnly label={`Delete “${c.title}”`} confirm="Delete" action={deleteChat.bind(null, c.id)} onDone={c.id === id ? "/assistant" : undefined} /></li>)}</ul></>}</aside>
      </div>
    </>
  );
}
