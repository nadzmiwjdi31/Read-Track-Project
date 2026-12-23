import type { Metadata } from "next";
import Link from "next/link";
import { one, type SP } from "@/lib/data";
import { aiConfigured } from "@/lib/env";
import { loadGraph } from "@/lib/load-graph";
import { requirePage } from "@/lib/supabase/server";
import { AiButton } from "@/components/client";
import { DemoButton } from "@/components/demo-button";
import { GraphExplorer } from "@/components/graph-explorer";
import { Empty, PageHeader, plural } from "@/components/ui";

export const metadata: Metadata = { title: "Knowledge graph" };

export default async function GraphPage({ searchParams }: { searchParams: SP }) {
  const { db } = await requirePage();
  const { graph } = await loadGraph(db);
  return (
    <>
      <PageHeader title="Knowledge graph" intro={graph.nodes.length ? `${plural(graph.nodes.length, "record")} and ${plural(graph.links.length, "link")}. Authors, tags, topics and sources are linked automatically as you add them.` : undefined}>
        {graph.nodes.length > 0 && <AiButton task="connections" label="Suggest links" busy="Comparing your notes" configured={aiConfigured()} />}
      </PageHeader>
      {graph.nodes.length ? <GraphExplorer graph={graph} focus={one((await searchParams).focus) || null} /> : <Empty action={<><Link href="/library/new" className="btn btn-primary">Add a source</Link><DemoButton /></>}>The graph draws itself from your records. Add a source with an author and a few tags, write a note about it, and they will appear here already connected.</Empty>}
    </>
  );
}
