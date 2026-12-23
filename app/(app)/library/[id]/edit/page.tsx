import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadItems } from "@/lib/ai/corpus";
import { getSettings } from "@/lib/data";
import { tally } from "@/lib/stats";
import { requirePage } from "@/lib/supabase/server";
import { ItemForm } from "@/components/item-form";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Edit entry" };

export default async function EditItem({ params }: { params: Promise<{ id: string }> }) {
  const { db } = await requirePage();
  const { id } = await params;
  const [items, { subjects }] = await Promise.all([loadItems(db), getSettings(db)]);
  const item = items.find((i) => i.id === id);
  if (!item) notFound();
  return <><PageHeader title="Edit entry" /><ItemForm item={item} subjects={subjects} authors={tally(items.flatMap((i) => i.authors)).map((a) => a.label)} tags={tally(items.flatMap((i) => i.tags)).map((a) => a.label)} /></>;
}
