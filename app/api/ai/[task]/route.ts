import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ANALYSIS_SECTIONS, type AnalysisSection } from "@/lib/constants";
import { route } from "@/lib/http";
import { ITEM_COLS } from "@/lib/ai/corpus";
import { LENSES, analyseDocument, developIdea, discoverConnections, evolution, observe, profile, recommend, roadmap, weekly } from "@/lib/ai/tasks";
import { must, type DB } from "@/lib/supabase/server";
import type { Item } from "@/lib/types";

export const maxDuration = 300;

const TASKS: Record<string, (db: DB, body: unknown) => Promise<object>> = {
  analyse: async (db, body) => {
    const v = z.object({
      item_id: z.uuid(), sections: z.array(z.enum(Object.keys(ANALYSIS_SECTIONS) as [AnalysisSection, ...AnalysisSection[]])).min(1),
      range: z.object({ from: z.number().int().min(1), to: z.number().int().min(1) }).optional(),
    }).parse(body);
    const item = must(await db.from("items").select(ITEM_COLS).eq("id", v.item_id).maybeSingle()) as unknown as Item | null;
    if (!item) throw new Error("That entry no longer exists.");
    return analyseDocument(db, item, v.sections, v.range);
  },
  connections: (db) => discoverConnections(db),
  develop: (db, body) => developIdea(db, z.object({ entry_id: z.uuid() }).parse(body).entry_id),
  observe: (db, body) => observe(db, z.object({ lens: z.enum(LENSES) }).parse(body).lens),
  evolution: (db, body) => evolution(db, z.object({ topic: z.string().trim().min(1) }).parse(body).topic),
  weekly: (db) => weekly(db),
  profile: (db) => profile(db),
  recommend: (db) => recommend(db),
  roadmap: (db, body) => {
    const v = z.object({ title: z.string().trim().min(3, "Describe what you want to understand.").max(400), description: z.string().max(4000).default("") }).parse(body);
    return roadmap(db, v.title, v.description);
  },
};

export const POST = route<{ task: string }>(async ({ db, req, params }) => {
  const task = Object.hasOwn(TASKS, params.task) ? TASKS[params.task] : null;
  if (!task) return Response.json({ error: "Unknown task." }, { status: 404 });
  const out = await task(db, await req.json().catch(() => ({})));
  revalidatePath("/", "layout");
  return out;
});
