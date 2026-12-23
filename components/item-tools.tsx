"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Star, Upload } from "lucide-react";
import { ANALYSIS_SECTIONS, STATUSES, type AnalysisSection, type Status } from "@/lib/constants";
import { setUploadResult, updateReading } from "@/lib/actions";
import { browserDb } from "@/lib/supabase/client";
import type { Chunk } from "@/lib/types";
import { AiButton, ErrorText, Spinner, useAct } from "./client";
import { EntryForm } from "./entry-form";

export function ReadingControls({ id, status, progress, rating }: { id: string; status: Status; progress: number; rating: number | null }) {
  const { pending, error, run } = useAct();
  const [p, setP] = useState(progress);
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <select aria-label="Reading status" className="field w-auto py-1.5 text-sm" value={status} disabled={pending} onChange={(e) => run(() => updateReading(id, { status: e.target.value as Status }))}>{Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <span className="flex" role="group" aria-label="Your rating">
          {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" disabled={pending} aria-pressed={rating === n} aria-label={`Rate ${n} out of 5`} className="p-1 text-navy transition-transform hover:scale-110" onClick={() => run(() => updateReading(id, { rating: rating === n ? null : n }))}><Star size={18} strokeWidth={1.5} fill={rating && n <= rating ? "currentColor" : "none"} /></button>)}
        </span>
        {pending && <Spinner />}
      </div>
      {(status === "reading" || status === "paused") && (
        <label className="flex max-w-sm items-center gap-3"><span className="text-ink-2">Progress</span>
          <input type="range" min={0} max={100} value={p} className="flex-1 accent-navy" onChange={(e) => setP(Number(e.target.value))} onPointerUp={() => p !== progress && run(() => updateReading(id, { progress: p }))} onKeyUp={() => p !== progress && run(() => updateReading(id, { progress: p }))} /><span className="w-10 text-right tabular-nums">{p}%</span></label>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

/** Attaches a file to an existing entry, or reads the stored file again. */
export function AttachFile({ id, userId, hasFile, failed }: { id: string; userId: string; hasFile: boolean; failed: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  async function process() {
    setBusy("Reading and indexing"); setError(null);
    const res = await fetch(`/api/documents/${id}/process`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (!res.ok) throw new Error((await res.json()).error);
  }
  const guard = async (fn: () => Promise<void>) => { try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); router.refresh(); } };
  const upload = (file: File) => guard(async () => {
    setBusy("Uploading"); setError(null);
    const ext = file.name.toLowerCase().split(".").pop();
    const path = `${userId}/${id}/source.${ext}`;
    const up = await browserDb().storage.from("documents").upload(path, file, { upsert: true, contentType: file.type || undefined });
    if (up.error) throw new Error(up.error.message);
    const { error } = await browserDb().from("items").update({ file_name: file.name, file_size: file.size, file_mime: file.type || null }).eq("id", id);
    if (error) throw new Error(error.message);
    const r = await setUploadResult(id, { file_path: path });
    if (!r.ok) throw new Error(r.error);
    await process();
  });
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <input ref={input} type="file" hidden data-testid="attach" accept=".pdf,.epub,.docx,.txt,.md,.html,.htm" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
      <button type="button" className="btn btn-plain" disabled={busy !== null} onClick={() => input.current?.click()}>{busy ? <Spinner /> : <Upload size={14} aria-hidden />}{busy ?? (hasFile ? "Replace file" : "Attach a file")}</button>
      {hasFile && failed && !busy && <button type="button" className="btn btn-plain" onClick={() => guard(process)}>Read the file again</button>}
      <ErrorText>{error}</ErrorText>
    </span>
  );
}

export function AnalysisRunner({ itemId, done, configured, pages, tokens }: { itemId: string; done: AnalysisSection[]; configured: boolean; pages: number | null; tokens: number }) {
  const all = Object.keys(ANALYSIS_SECTIONS) as AnalysisSection[];
  const [pick, setPick] = useState<AnalysisSection[]>(done.length ? all.filter((s) => !done.includes(s)) : all.filter((s) => s !== "connections"));
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const range = pages && (from || to) ? { from: Math.max(1, Number(from) || 1), to: Math.min(pages, Number(to) || pages) } : undefined;
  const share = range && pages ? Math.max(0, range.to - range.from + 1) / pages : 1;
  return (
    <div className="panel space-y-4 p-4">
      <fieldset><legend className="mb-2 text-sm font-medium">What should AI prepare?</legend>
        <div className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2 lg:grid-cols-4">{all.map((s) => <label key={s} className="flex items-center gap-2"><input type="checkbox" className="accent-navy" checked={pick.includes(s)} onChange={(e) => setPick(e.target.checked ? [...pick, s] : pick.filter((x) => x !== s))} />{ANALYSIS_SECTIONS[s]}</label>)}</div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        {pages && <span className="flex items-center gap-2 text-sm text-ink-2">Pages <input aria-label="From page" inputMode="numeric" placeholder="1" value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, ""))} className="field w-16 px-2 py-1 text-sm" /> to <input aria-label="To page" inputMode="numeric" placeholder={String(pages)} value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, ""))} className="field w-16 px-2 py-1 text-sm" /></span>}
        {pick.length > 0 ? <AiButton primary task="analyse" configured={configured} body={{ item_id: itemId, sections: pick, range }} label={done.some((d) => pick.includes(d)) ? "Prepare again" : "Read and prepare"} busy="Reading" /> : <span className="text-sm text-ink-2">Choose at least one part.</span>}
        <span className="text-sm text-ink-3">About {Math.max(1, Math.round((tokens * share) / 1000)).toLocaleString("en")}k tokens of text</span>
      </div>
    </div>
  );
}

export function PassageList({ chunks, itemId, title, highlight, topics, tags }: { chunks: Chunk[]; itemId: string; title: string; highlight?: string; topics: string[]; tags: string[] }) {
  const [saving, setSaving] = useState<{ chunk: Chunk; text: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  return (
    <ol className="space-y-1">
      {chunks.map((c, i) => {
        const where = c.page ? `PDF p. ${c.page}` : c.locator;
        const prev = i > 0 ? (chunks[i - 1].page ?? chunks[i - 1].locator) : null;
        return (
          <li key={c.id} id={`p-${c.id}`} className="grid scroll-mt-24 gap-x-6 md:grid-cols-[110px_1fr]">
            <span className="pt-3 text-sm text-ink-3 md:text-right">{(c.page ?? c.locator) !== prev && where}</span>
            <div className={`group rounded-md px-4 py-2.5 ${c.id === highlight ? "bg-wash" : ""}`}>
              <p className="max-w-[68ch] font-serif text-lg leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{c.content}</p>
              {saving?.chunk.id === c.id ? (
                <div className="mt-4 border-t border-line pt-4"><EntryForm key={saving.text} compact preset={{ kind: "quotation", body: saving.text, item_id: itemId, chunk_id: c.id, page_ref: where ?? "" }} sources={[{ id: itemId, title }]} topics={topics} tags={tags} onSaved={() => { setSaved(c.id); setSaving(null); }} /></div>
              ) : <button type="button" className="mt-1 text-sm text-ink-3 opacity-0 group-hover:opacity-100 hover:text-ink hover:underline focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                onClick={() => { const s = window.getSelection()?.toString().trim(); setSaved(null); setSaving({ chunk: c, text: s && c.content.replace(/\s+/g, " ").includes(s.replace(/\s+/g, " ")) ? s : c.content }); }}>{saved === c.id ? "Saved to your commonplace book. Save another" : "Save selection or passage as a quotation"}</button>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
