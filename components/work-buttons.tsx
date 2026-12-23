"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { addWork, confirmInfluence, createObjective, addStep, deleteStep, updateStep, respondToInsight } from "@/lib/actions";
import { AiButton, ConfirmButton, ErrorText, Label, Spinner, useAct } from "./client";
import { useRouter } from "next/navigation";

export function AddWorkButton({ work, insightId, stepId }: { work: { title: string; author?: string | null; year?: string | null; type?: string }; insightId?: string; stepId?: string }) {
  const { pending, error, run } = useAct();
  const [id, setId] = useState<string | null>(null);
  if (id) return <Link className="link text-sm" href={`/library/${id}`}>In your library</Link>;
  return <span className="inline-flex flex-col items-start gap-1"><button type="button" className="btn btn-plain" disabled={pending} onClick={() => run(() => addWork({ ...work, insightId, stepId }), (d) => setId(d.id))}>{pending ? <Spinner /> : <Plus size={14} aria-hidden />}Want to read</button><ErrorText>{error}</ErrorText></span>;
}

export function DismissButton({ id }: { id: string }) {
  const { pending, error, run } = useAct();
  return <><button type="button" className="btn btn-quiet" disabled={pending} onClick={() => run(() => respondToInsight(id, { status: "dismissed" }))}>Not for me</button><ErrorText>{error}</ErrorText></>;
}

/** The only way the app ever records that a work changed your mind. */
export function InfluenceButton({ itemId, entryId, confirmed }: { itemId: string; entryId: string; confirmed: boolean }) {
  const { pending, error, run } = useAct();
  return <span className="inline-flex items-center gap-2 text-sm">{confirmed && <span className="text-good">You confirmed this influence</span>}<button type="button" className="link" disabled={pending} onClick={() => run(() => confirmInfluence(itemId, entryId, !confirmed))}>{confirmed ? "Undo" : "This influenced me"}</button><ErrorText>{error}</ErrorText></span>;
}

export function ObjectiveForm({ configured }: { configured: boolean }) {
  const [title, setTitle] = useState(""), [detail, setDetail] = useState("");
  const { pending, error, run } = useAct();
  const router = useRouter();
  const open = (id: string) => { setTitle(""); setDetail(""); router.push(`/discover?tab=objectives&objective=${id}`); };
  return (
    <div className="panel max-w-3xl space-y-3 p-5">
      <div><Label htmlFor="o-title">What do you want to understand?</Label><input id="o-title" className="field font-serif text-lg" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="The political economy of Southeast Asia" /></div>
      <div><Label htmlFor="o-detail" hint="Optional">Where are you starting from, and why does it matter to you?</Label><textarea id="o-detail" className="field" rows={2} value={detail} onChange={(e) => setDetail(e.target.value)} /></div>
      <div className="flex flex-wrap items-center gap-2">
        {title.trim().length > 2 ? <AiButton primary task="roadmap" body={{ title, description: detail }} label="Plan a reading pathway" busy="Planning" configured={configured} onDone={(r) => open(String(r.id))} /> : <span className="text-sm text-ink-2">Name an objective to begin.</span>}
        {title.trim() && <button type="button" className="btn btn-quiet" disabled={pending} onClick={() => run(() => createObjective(title, detail), (d) => open(d.id))}>{pending && <Spinner />}Build it by hand</button>}<ErrorText>{error}</ErrorText>
      </div>
    </div>
  );
}

export function StepCheck({ id, done, label }: { id: string; done: boolean; label: string }) {
  const { pending, run } = useAct();
  return <input type="checkbox" className="mt-1.5 h-4 w-4 shrink-0 accent-navy" aria-label={`Done: ${label}`} checked={done} disabled={pending} onChange={(e) => run(() => updateStep(id, e.target.checked))} />;
}
export const StepDelete = ({ id }: { id: string }) => <ConfirmButton iconOnly label="Remove step" confirm="Remove" action={deleteStep.bind(null, id)} />;

export function StepForm({ objectiveId }: { objectiveId: string }) {
  const { pending, error, run } = useAct();
  const [n, setN] = useState(0);
  return (
    <form key={n} className="flex flex-wrap items-center gap-2" action={(f) => run(() => addStep(objectiveId, { kind: String(f.get("kind")), title: String(f.get("title")), author: String(f.get("author") ?? "") }), () => setN(n + 1))}>
      <select name="kind" aria-label="Kind of step" className="field w-auto py-1.5 text-sm"><option value="book">Book</option><option value="article">Article</option><option value="paper">Paper</option><option value="report">Report</option><option value="question">Question</option></select>
      <input name="title" required aria-label="Title or question" placeholder="Title or question" className="field min-w-52 flex-1 py-1.5 text-sm" /><input name="author" aria-label="Author" placeholder="Author" className="field w-44 py-1.5 text-sm" /><button className="btn btn-plain" disabled={pending}>{pending && <Spinner />}Add step</button><ErrorText>{error}</ErrorText>
    </form>
  );
}
