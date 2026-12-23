import { revalidatePath } from "next/cache";
import { extractDocument } from "@/lib/extract";
import { processDocument } from "@/lib/ingest";
import { route } from "@/lib/http";
import { must } from "@/lib/supabase/server";
import type { Item } from "@/lib/types";
import { ITEM_COLS } from "@/lib/ai/corpus";

export const maxDuration = 300;

/** Reads the stored file, splits it into passages and indexes them. */
export const POST = route<{ id: string }>(async ({ db, user, req, params }) => {
  const started = Date.now();
  const { fill = false, useAi = false } = (await req.json().catch(() => ({}))) as { fill?: boolean; useAi?: boolean };
  const item = must(await db.from("items").select(ITEM_COLS).eq("id", params.id).maybeSingle()) as unknown as Item | null;
  if (!item?.file_path) throw new Error("No file is attached to this entry.");
  try {
    const file = must(await db.storage.from("documents").download(item.file_path)) as Blob;
    const x = await extractDocument(new Uint8Array(await file.arrayBuffer()), item.file_name ?? item.file_path);
    const result = await processDocument(db, item, x, { fill, useAi, userId: user.id, deadline: started + 240_000 });
    revalidatePath("/", "layout");
    return result;
  } catch (e) {
    await db.from("items").update({ doc_status: "failed", doc_error: (e as Error).message.slice(0, 500) }).eq("id", item.id);
    revalidatePath("/", "layout");
    throw e;
  }
});
