"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ENTRY_KINDS, type EntryKind } from "@/lib/constants";
import { saveEntry } from "@/lib/actions";
import type { Entry } from "@/lib/types";
import { ErrorText, Label, Spinner, TagInput, useAct } from "./client";

const HINT: Partial<Record<EntryKind, string>> = {
  quotation: "Someone else’s words, copied exactly", passage: "A longer extract from a source", opinion: "What you currently believe. Dated opinions build the evolution timeline",
  argument: "A claim and the reasons for it", question: "Something you cannot answer yet", unfinished: "Incomplete is fine", daily: "What you learned today, and what is still open",
};

export function EntryForm({ entry, preset, sources, topics, tags, compact, onSaved }: {
  entry?: Entry; preset?: Partial<Entry>; sources: { id: string; title: string }[]; topics: string[]; tags: string[]; compact?: boolean; onSaved?: () => void;
}) {
  const base = entry ?? preset ?? {};
  const [kind, setKind] = useState<EntryKind>(base.kind ?? "observation");
  const [v, setV] = useState({ title: base.title ?? "", body: base.body ?? "", open_questions: base.open_questions ?? "", topic: base.topic ?? "", item_id: base.item_id ?? "", page_ref: base.page_ref ?? "", entry_date: base.entry_date ?? new Date().toLocaleDateString("en-CA") });
  const [tagged, setTagged] = useState<string[]>(base.tags ?? []);
  const { pending, error, run } = useAct();
  const router = useRouter();
  const bind = (k: keyof typeof v) => ({ id: `e-${k}`, value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }), className: "field" });
  const quoted = kind === "quotation" || kind === "passage";

  const submit = () => run(() => saveEntry({ ...v, kind, tags: tagged, chunk_id: base.chunk_id ?? null, resolved: base.resolved ?? false }, entry?.id), ({ id }) => (onSaved ? onSaved() : router.push(`/commonplace/${id}`)));
  return (
    <form action={submit} className="max-w-3xl space-y-4">
      <div className="grid gap-4 sm:grid-cols-[210px_1fr]">
        <div><Label htmlFor="e-kind">Kind</Label><select id="e-kind" className="field" value={kind} onChange={(e) => setKind(e.target.value as EntryKind)}>{Object.entries(ENTRY_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><Label htmlFor="e-title" hint="Optional">Title</Label><input {...bind("title")} /></div>
      </div>
      <div>
        <Label htmlFor="e-body" hint={HINT[kind]}>{kind === "daily" ? "What did you learn?" : quoted ? "Text" : "Your words"}</Label>
        <textarea {...bind("body")} required rows={compact ? 5 : 9} className={`field leading-relaxed ${quoted ? "font-serif text-lg" : ""}`} />
      </div>
      {kind === "daily" && <div><Label htmlFor="e-open_questions">What remains unanswered?</Label><textarea {...bind("open_questions")} rows={3} /></div>}
      <div className="grid gap-4 sm:grid-cols-[1fr_170px]">
        <div><Label htmlFor="e-item_id">Source</Label><select {...bind("item_id")}><option value="">No source</option>{sources.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select></div>
        <div><Label htmlFor="e-page_ref">Page or place</Label><input {...bind("page_ref")} placeholder="p. 42" /></div>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_170px]">
        <div><Label htmlFor="e-topic" hint="Groups opinions over time">Topic</Label><input {...bind("topic")} list="topics" /><datalist id="topics">{topics.map((t) => <option key={t} value={t} />)}</datalist></div>
        <div><Label htmlFor="e-tags">Tags</Label><TagInput id="e-tags" value={tagged} onChange={setTagged} suggestions={tags} /></div>
        <div><Label htmlFor="e-entry_date">Date</Label><input {...bind("entry_date")} type="date" required /></div>
      </div>
      <div className="flex flex-wrap items-center gap-3"><button className="btn btn-primary" disabled={pending}>{pending && <Spinner />}{entry ? "Save changes" : "Save entry"}</button>{(onSaved || entry) && <button type="button" className="btn btn-quiet" onClick={() => (onSaved ? onSaved() : router.back())}>Cancel</button>}<ErrorText>{error}</ErrorText></div>
    </form>
  );
}
