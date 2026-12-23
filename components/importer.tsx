"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, FileText, FolderOpen, Upload } from "lucide-react";
import clsx from "clsx";
import { browserDb } from "@/lib/supabase/client";
import { createForUpload, setUploadResult } from "@/lib/actions";
import { ErrorText, Label, Spinner } from "./client";

type Row = { file: File; name: string; state: "waiting" | "uploading" | "reading" | "done" | "duplicate" | "warning" | "failed"; note?: string; id?: string };
const EXT = /\.(pdf|epub|docx|txt|md|markdown|html?)$/i;
const MIME: Record<string, string> = { pdf: "application/pdf", epub: "application/epub+zip", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", md: "text/markdown", markdown: "text/markdown", html: "text/html", htm: "text/html" };
const LABEL: Record<Row["state"], string> = { waiting: "Waiting", uploading: "Uploading", reading: "Reading and indexing", done: "Added", duplicate: "Already in your library", warning: "Added", failed: "Not added" };

async function sha256(file: File) {
  const d = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Adds many files one after another. Closing the page stops the queue; importing the same folder again skips what is already there. */
export function FileImporter({ aiConfigured, guess }: { aiConfigured: boolean; guess: (name: string) => Promise<{ title?: string; authors?: string[]; publication_date?: string }> }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const [useAi, setUseAi] = useState(aiConfigured);
  const [skipped, setSkipped] = useState(0);
  const [over, setOver] = useState(false);
  const stop = useRef(false);
  const files = useRef<HTMLInputElement>(null), folder = useRef<HTMLInputElement>(null);
  const router = useRouter();

  function choose(list: File[]) {
    // Hidden files and the lock files Word leaves behind are never documents.
    const good = list.filter((f) => EXT.test(f.name) && !/^(\.|~\$)/.test(f.name));
    setSkipped((n) => n + list.length - good.length);
    setRows((r) => [...r, ...good.filter((f) => !r.some((x) => x.name === f.name && x.file.size === f.size)).map((file): Row => ({ file, name: file.name, state: "waiting" }))]);
  }

  async function one(row: Row, update: (p: Partial<Row>) => void) {
    const ext = row.name.toLowerCase().split(".").pop()!;
    try {
      update({ state: "uploading", note: undefined });
      const [file_hash, meta] = await Promise.all([sha256(row.file), guess(row.name)]);
      const made = await createForUpload({ title: meta.title ?? row.name, authors: meta.authors ?? [], publication_date: meta.publication_date ?? null, file_name: row.name, file_size: row.file.size, file_mime: MIME[ext], file_hash });
      if (!made.ok) throw new Error(made.error);
      const { id, duplicate, userId } = made.data;
      if (duplicate) return update({ state: "duplicate", id });
      const path = `${userId}/${id}/source.${ext}`;
      const up = await browserDb().storage.from("documents").upload(path, row.file, { contentType: MIME[ext], upsert: true });
      if (up.error) {
        const why = /exceeded|too large|maximum/i.test(up.error.message) ? "The file is larger than your Supabase storage limit, so only its title was recorded. Raise the limit in Supabase, or attach a smaller copy." : up.error.message;
        await setUploadResult(id, { error: why });
        return update({ state: "warning", id, note: why });
      }
      await setUploadResult(id, { file_path: path });
      update({ state: "reading", id });
      const res = await fetch(`/api/documents/${id}/process`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fill: true, useAi }) });
      const json = await res.json();
      if (!res.ok) return update({ state: "warning", id, note: `Saved, but its text could not be read. ${json.error}` });
      const notes = [json.status === "no_text" && "This looks like a scan with no text layer, so it can be opened but not searched or analysed. Run it through OCR and upload it again to change that.", ...json.warnings].filter(Boolean);
      update({ state: notes.length ? "warning" : "done", name: json.title, note: notes.join(" ") || `${json.chunks} passages` });
    } catch (e) {
      update({ state: "failed", note: e instanceof TypeError ? "The server could not be reached." : (e as Error).message });
    }
  }

  async function start() {
    stop.current = false;
    setRunning(true);
    for (let i = 0; i < rows.length && !stop.current; i++) {
      if (!["waiting", "failed"].includes(rows[i].state)) continue;
      await one(rows[i], (p) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x))));
    }
    setRunning(false);
    router.refresh();
  }

  const left = rows.filter((r) => r.state === "waiting" || r.state === "failed").length;
  return (
    <div className="max-w-3xl space-y-5">
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={async (e) => { e.preventDefault(); setOver(false); choose(await dropped(e.dataTransfer)); }}
        className={clsx("rounded-lg border-2 border-dashed px-6 py-9 text-center transition-colors", over ? "border-navy bg-wash" : "border-line-2 bg-sheet")}>
        <p className="font-serif text-xl">Drop files or a whole folder here</p>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-2">PDF, EPUB, Word, text, Markdown and HTML. Subfolders are included. Files go to your own private storage.</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button type="button" className="btn btn-plain" onClick={() => folder.current?.click()}><FolderOpen size={15} aria-hidden />Choose a folder</button>
          <button type="button" className="btn btn-plain" onClick={() => files.current?.click()}><FileText size={15} aria-hidden />Choose files</button>
        </div>
        <input ref={files} type="file" multiple hidden data-testid="files" accept=".pdf,.epub,.docx,.txt,.md,.markdown,.html,.htm" onChange={(e) => { choose([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <input ref={folder} {...{ webkitdirectory: "" }} type="file" multiple hidden data-testid="folder" onChange={(e) => { choose([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </div>

      {aiConfigured && (
        <label className="flex items-start gap-2.5 text-sm"><input type="checkbox" className="mt-1 accent-navy" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} disabled={running} />
          <span>Let AI read the opening pages to identify the author, date and subject<span className="block text-ink-2">Sends the first few pages of each file to Anthropic. This is one small paid request per file.</span></span></label>
      )}

      {rows.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            {running ? <button type="button" className="btn btn-plain" onClick={() => (stop.current = true)}>Stop after this file</button> : left > 0 && <button type="button" className="btn btn-primary" onClick={start}><Upload size={14} aria-hidden />{`Import ${left} ${left === 1 ? "file" : "files"}`}</button>}
            {!running && left === 0 && <Link href="/library" className="btn btn-primary">See your library</Link>}
            <span role="status" className="text-sm text-ink-2">{rows.length - left} of {rows.length} processed{skipped > 0 && `. ${skipped} unsupported ${skipped === 1 ? "file was" : "files were"} left out`}</span>
          </div>
          <ul className="panel divide-y divide-line">
            {rows.map((r, i) => (
              <li key={i} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                <span className="mt-0.5 w-4 shrink-0" aria-hidden>{r.state === "uploading" || r.state === "reading" ? <Spinner /> : r.state === "done" || r.state === "duplicate" ? <CircleCheck size={15} className="text-good" /> : r.state === "failed" || r.state === "warning" ? <CircleAlert size={15} className={r.state === "failed" ? "text-bad" : "text-inferred"} /> : null}</span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{r.id ? <Link href={`/library/${r.id}`} className="font-medium hover:underline">{r.name}</Link> : r.name}{r.note && <span className="block text-ink-2">{r.note}</span>}</span>
                <span className="shrink-0 text-ink-2">{LABEL[r.state]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {rows.length === 0 && skipped > 0 && <ErrorText>None of those files are in a supported format.</ErrorText>}
    </div>
  );
}

type FsEntry = { isFile: boolean; isDirectory: boolean; file: (ok: (f: File) => void, no: () => void) => void; createReader: () => { readEntries: (ok: (e: FsEntry[]) => void, no: () => void) => void } };
/** Walks dropped folders, which browsers expose only through the entries interface. */
async function dropped(dt: DataTransfer): Promise<File[]> {
  const roots = [...dt.items].map((i) => i.webkitGetAsEntry?.() as unknown as FsEntry | null);
  if (!roots.some(Boolean)) return [...dt.files];
  const walk = async (e: FsEntry): Promise<File[]> => {
    if (e.isFile) return new Promise((ok) => e.file((f) => ok([f]), () => ok([])));
    const reader = e.createReader(), kids: FsEntry[] = [];
    for (;;) { const batch = await new Promise<FsEntry[]>((ok) => reader.readEntries(ok, () => ok([]))); if (!batch.length) break; kids.push(...batch); }
    return (await Promise.all(kids.map(walk))).flat();
  };
  return (await Promise.all(roots.filter((r): r is FsEntry => Boolean(r)).map(walk))).flat();
}

export function UrlImporter({ aiConfigured }: { aiConfigured: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  async function submit(f: FormData) {
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/import-url", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: f.get("url"), useAi: f.get("ai") === "on" }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      router.push(`/library/${json.id}`);
    } catch (e) {
      setError(e instanceof TypeError ? "The server could not be reached." : (e as Error).message);
      setBusy(false);
    }
  }
  return (
    <form action={submit} className="max-w-3xl space-y-4">
      <div><Label htmlFor="link">Link to an article, paper or PDF</Label><input id="link" name="url" type="url" required className="field" placeholder="https://" /></div>
      <p className="max-w-[65ch] text-sm text-ink-2">The title, author, publication and date are read from the page, and its text is saved so you can search and question it later. Pages behind a login or paywall cannot be read; save them as PDF and upload that instead.</p>
      {aiConfigured && <label className="flex items-center gap-2.5 text-sm"><input name="ai" type="checkbox" className="accent-navy" />Let AI fill in missing details from the opening text</label>}
      <button className="btn btn-primary" disabled={busy}>{busy && <Spinner />}{busy ? "Reading the page" : "Add from link"}</button><ErrorText>{error}</ErrorText>
    </form>
  );
}
