import type { Metadata } from "next";
import { ENTRY_KINDS, type EntryKind } from "@/lib/constants";
import { loadEntries } from "@/lib/ai/corpus";
import { one, type SP } from "@/lib/data";
import { tally } from "@/lib/stats";
import { requirePage } from "@/lib/supabase/server";
import { EntryForm } from "@/components/entry-form";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "New entry" };

export default async function NewEntry({ searchParams }: { searchParams: SP }) {
  const { db } = await requirePage();
  const sp = await searchParams;
  const [entries, sources] = await Promise.all([loadEntries(db), db.from("items").select("id, title").order("title").limit(1000)]);
  const labels = tally(entries.flatMap((e) => [e.topic, ...e.tags])).map((l) => l.label);
  const kind = one(sp.kind) in ENTRY_KINDS ? (one(sp.kind) as EntryKind) : undefined;
  return <><PageHeader title="New entry" /><EntryForm preset={{ kind, item_id: one(sp.source) || null, topic: one(sp.topic) || null }} sources={sources.data ?? []} topics={labels} tags={labels} /></>;
}
