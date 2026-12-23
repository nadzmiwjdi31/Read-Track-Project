import JSZip from "jszip";
import { ENTRY_KINDS, CATEGORIES, STATUSES } from "@/lib/constants";
import { loadEntries, loadItems } from "@/lib/ai/corpus";
import { route } from "@/lib/http";
import { fetchAll } from "@/lib/supabase/server";
import type { Analysis } from "@/lib/types";

const fileName = (s: string) => s.replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 90) || "Untitled";
const yaml = (o: Record<string, unknown>) => `---\n${Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n")}\n---\n`;

/** ?format=markdown gives a zip of linked Markdown files (it opens as an Obsidian vault). ?format=json gives every record. */
export const GET = route(async ({ db, req }) => {
  const day = new Date().toISOString().slice(0, 10);
  const attach = (name: string, type: string) => ({ "content-type": type, "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" });
  const [items, entries] = await Promise.all([loadItems(db), loadEntries(db)]);
  const analyses = await fetchAll<Analysis>((a, b) => db.from("analyses").select("*").order("id").range(a, b));

  if (new URL(req.url).searchParams.get("format") === "json") {
    const rest: Record<string, unknown> = {};
    for (const [t, cols] of [["nodes", "id, type, label, description, origin, is_demo, created_at"], ["edges", "*"], ["insights", "*"], ["chats", "*"], ["messages", "*"], ["objectives", "*"], ["objective_steps", "*"], ["ai_runs", "*"]] as const)
      rest[t] = await fetchAll((a, b) => db.from(t).select(cols).order("id").range(a, b));
    return new Response(JSON.stringify({ exported_at: new Date().toISOString(), app: "mindspace", version: 1, items, entries: entries.map(({ item: _i, ...e }) => e), analyses, ...rest }, null, 2), { headers: attach(`mindspace-${day}.json`, "application/json") });
  }

  const zip = new JSZip();
  const used = new Set<string>();
  const unique = (dir: string, base: string) => { let n = base, i = 2; while (used.has(`${dir}/${n}`.toLowerCase())) n = `${base} ${i++}`; used.add(`${dir}/${n}`.toLowerCase()); return n; };
  const names = new Map(items.map((i) => [i.id, unique("Library", fileName(i.title))]));
  for (const i of items) {
    const quotes = entries.filter((e) => e.item_id === i.id);
    const summary = analyses.find((a) => a.item_id === i.id && a.section === "summary")?.content as { overview?: string } | undefined;
    zip.file(`Library/${names.get(i.id)}.md`, yaml({ title: i.title, authors: i.authors, publisher: i.publisher, published: i.publication_date, added: i.created_at.slice(0, 10), category: CATEGORIES[i.category], subject: i.subject, tags: i.tags, status: STATUSES[i.status], rating: i.rating, started: i.started_on, finished: i.finished_on, url: i.url, isbn: i.isbn, doi: i.doi, demonstration: i.is_demo || null }) + [
      `# ${i.title}`, i.main_arguments && `## Main arguments\n\n${i.main_arguments}`, i.notes && `## Notes\n\n${i.notes}`, summary?.overview && `## Summary (written by AI)\n\n${summary.overview}`,
      quotes.length && `## From the commonplace book\n\n${quotes.map((q) => `### ${ENTRY_KINDS[q.kind]}, ${q.entry_date}\n\n${q.kind === "quotation" || q.kind === "passage" ? q.body.split("\n").map((l) => `> ${l}`).join("\n") : q.body}${q.page_ref ? `\n\n(${q.page_ref})` : ""}`).join("\n\n")}`,
    ].filter(Boolean).join("\n\n") + "\n");
  }
  for (const e of entries) {
    const name = unique("Commonplace", fileName(`${e.entry_date} ${e.title || e.body.slice(0, 60)}`));
    zip.file(`Commonplace/${name}.md`, yaml({ kind: ENTRY_KINDS[e.kind], date: e.entry_date, topic: e.topic, tags: e.tags, page: e.page_ref, demonstration: e.is_demo || null }) + `${e.body}\n${e.open_questions ? `\n## Open questions\n\n${e.open_questions}\n` : ""}${e.item_id && names.has(e.item_id) ? `\nSource: [[${names.get(e.item_id)}]]\n` : ""}`);
  }
  return new Response(await zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" }), { headers: attach(`mindspace-${day}.zip`, "application/zip") });
});
