"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CATEGORIES, STATUSES, type Category, type Status } from "@/lib/constants";
import { lookUp, saveItem, type ItemInput } from "@/lib/actions";
import type { CatalogueHit } from "@/lib/catalogue";
import type { Item } from "@/lib/types";
import { ErrorText, Label, Spinner, TagInput, useAct } from "./client";

const text = (item: Item | undefined, k: keyof Item) => (item?.[k] as string | null) ?? "";
const FIELDS = ["title", "publisher", "publication_date", "subject", "notes", "main_arguments", "url", "isbn", "doi", "source_region", "perspective", "started_on", "finished_on", "cover_url"] as const;
type F = Record<(typeof FIELDS)[number], string>;

export function ItemForm({ item, subjects, authors, tags }: { item?: Item; subjects: string[]; authors: string[]; tags: string[] }) {
  const router = useRouter();
  const save = useAct(), look = useAct();
  const [f, setF] = useState<F>(() => Object.fromEntries(FIELDS.map((k) => [k, text(item, k)])) as F);
  const [who, setWho] = useState<string[]>(item?.authors ?? []);
  const [tagged, setTagged] = useState<string[]>(item?.tags ?? []);
  const [category, setCategory] = useState<Category>(item?.category ?? "book");
  const [status, setStatus] = useState<Status>(item?.status ?? "want");
  const [progress, setProgress] = useState(item?.progress ?? 0);
  const [rating, setRating] = useState(item?.rating ?? 0);
  const [hits, setHits] = useState<CatalogueHit[]>([]);

  const bind = (k: keyof F) => ({ id: k, value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value }), className: "field" });
  const apply = (h: CatalogueHit) => {
    setF({ ...f, title: h.title ?? f.title, publisher: h.publisher ?? f.publisher, publication_date: h.publication_date ?? f.publication_date, isbn: h.isbn ?? f.isbn, doi: h.doi ?? f.doi, cover_url: h.cover ?? f.cover_url });
    if (h.authors?.length) setWho(h.authors);
    setHits([]);
  };
  const submit = () => {
    const input: ItemInput = { ...f, authors: who, tags: tagged, category, status, progress, rating: rating || null };
    save.run(() => saveItem(input, item?.id), ({ id }) => router.push(`/library/${id}`));
  };

  return (
    <form action={submit} className="max-w-3xl space-y-8">
      <div className="space-y-4">
        <div><Label htmlFor="title">Title</Label><input {...bind("title")} required /></div>
        <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
          <div><Label htmlFor="authors" hint="Separate with commas">Author</Label><TagInput id="authors" value={who} onChange={setWho} suggestions={authors} /></div>
          <div><Label htmlFor="category">Type</Label><select id="category" className="field" value={category} onChange={(e) => setCategory(e.target.value as Category)}>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="isbn">ISBN</Label><input {...bind("isbn")} /></div><div><Label htmlFor="doi">DOI</Label><input {...bind("doi")} /></div></div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-plain" disabled={look.pending} onClick={() => look.run(() => lookUp({ title: f.title, author: who[0] ?? "", isbn: f.isbn, doi: f.doi, category }), setHits)}>{look.pending && <Spinner />}Look up details</button>
          <span className="text-sm text-ink-2">Searches Open Library and Crossref by title, ISBN or DOI.</span><ErrorText>{look.error}</ErrorText>
        </div>
        {hits.length > 0 && (
          <ul className="panel divide-y divide-line">
            {hits.map((h) => <li key={h.url} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm"><span><span className="font-medium">{h.title}</span> <span className="text-ink-2">{[h.authors?.join(", "), h.publication_date?.slice(0, 4), h.source].filter(Boolean).join(" · ")}</span></span><button type="button" className="btn btn-plain" onClick={() => apply(h)}>Use these details</button></li>)}
          </ul>
        )}
      </div>

      <div className="grid gap-4 border-t border-line pt-7 sm:grid-cols-2">
        <div><Label htmlFor="publisher" hint="Or newspaper, journal, site">Publisher</Label><input {...bind("publisher")} /></div>
        <div><Label htmlFor="publication_date" hint="1859 or 2020-05-14; use -375 for BCE">Publication date</Label><input {...bind("publication_date")} /></div>
        <div><Label htmlFor="subject">Subject</Label><input {...bind("subject")} list="subjects" /><datalist id="subjects">{subjects.map((s) => <option key={s} value={s} />)}</datalist></div>
        <div><Label htmlFor="tags" hint="These become concepts in the graph">Tags</Label><TagInput id="tags" value={tagged} onChange={setTagged} suggestions={tags} /></div>
        <div><Label htmlFor="source_region" hint="Used to show source diversity">Country or region of origin</Label><input {...bind("source_region")} /></div>
        <div><Label htmlFor="perspective" hint="For example realism or feminism">Theoretical perspective</Label><input {...bind("perspective")} /></div>
        <div className="sm:col-span-2"><Label htmlFor="url">Link</Label><input {...bind("url")} type="url" placeholder="https://" /></div>
        <div className="sm:col-span-2"><Label htmlFor="cover_url">Cover image link</Label><input {...bind("cover_url")} type="url" placeholder="https://" /></div>
      </div>

      <div className="grid gap-4 border-t border-line pt-7 sm:grid-cols-3">
        <div><Label htmlFor="status">Reading status</Label><select id="status" className="field" value={status} onChange={(e) => setStatus(e.target.value as Status)}>{Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><Label htmlFor="progress">Progress, %</Label><input id="progress" type="number" min={0} max={100} className="field" value={status === "completed" ? 100 : progress} disabled={status === "completed"} onChange={(e) => setProgress(Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))))} /></div>
        <div><Label htmlFor="rating">Your rating</Label><select id="rating" className="field" value={rating} onChange={(e) => setRating(Number(e.target.value))}><option value={0}>Not rated</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} out of 5</option>)}</select></div>
        <div><Label htmlFor="started_on">Started</Label><input {...bind("started_on")} type="date" /></div>
        <div><Label htmlFor="finished_on">Finished</Label><input {...bind("finished_on")} type="date" /></div>
      </div>

      <div className="space-y-4 border-t border-line pt-7">
        <div><Label htmlFor="main_arguments">Main arguments</Label><textarea {...bind("main_arguments")} rows={4} /></div>
        <div><Label htmlFor="notes">Your notes</Label><textarea {...bind("notes")} rows={6} /></div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={save.pending}>{save.pending && <Spinner />}{item ? "Save changes" : "Add to library"}</button>
        <button type="button" className="btn btn-quiet" onClick={() => router.back()}>Cancel</button><ErrorText>{save.error}</ErrorText>
      </div>
    </form>
  );
}
