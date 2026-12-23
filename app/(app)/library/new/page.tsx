import type { Metadata } from "next";
import { loadItems } from "@/lib/ai/corpus";
import { getSettings, one, type SP } from "@/lib/data";
import { aiConfigured } from "@/lib/env";
import { metaFromFileName } from "@/lib/extract";
import { tally } from "@/lib/stats";
import { requirePage } from "@/lib/supabase/server";
import { PageHeader, Tabs } from "@/components/ui";
import { FileImporter, UrlImporter } from "@/components/importer";
import { ItemForm } from "@/components/item-form";

export const metadata: Metadata = { title: "Add to library" };

async function guess(name: string) {
  "use server";
  return metaFromFileName(String(name));
}

export default async function NewItem({ searchParams }: { searchParams: SP }) {
  const { db } = await requirePage();
  const tab = one((await searchParams).tab) || "manual";
  const [items, { subjects }] = await Promise.all([loadItems(db), getSettings(db)]);
  return (
    <>
      <PageHeader title="Add to library" />
      <Tabs current={tab} tabs={[{ id: "manual", label: "Enter details", href: "/library/new" }, { id: "link", label: "Paste a link", href: "/library/new?tab=link" }, { id: "files", label: "Upload files or a folder", href: "/library/new?tab=files" }]} />
      {tab === "files" ? <FileImporter aiConfigured={aiConfigured()} guess={guess} /> : tab === "link" ? <UrlImporter aiConfigured={aiConfigured()} />
        : <ItemForm subjects={subjects} authors={tally(items.flatMap((i) => i.authors)).map((a) => a.label)} tags={tally(items.flatMap((i) => i.tags)).map((a) => a.label)} />}
    </>
  );
}
