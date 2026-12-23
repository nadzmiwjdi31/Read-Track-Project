"use client";

import Link from "next/link";
import { useState } from "react";
import clsx from "clsx";
import { Check, Plus, X } from "lucide-react";
import { addEdge, deleteEdge, reviewEdge } from "@/lib/actions";
import type { Evidence, Strength } from "@/lib/types";
import { ErrorText, Spinner, useAct } from "./client";
import { EvidenceList, InferredTag, StrengthMark } from "./ui";

export type LinkRow = { id: string; relation: string; outgoing: boolean; origin: "user" | "ai"; status: "suggested" | "confirmed" | "rejected"; strength: Strength | null; rationale: string | null; evidence: Evidence[]; other: { label: string; href: string | null; kind: string }; self?: string };

export function ReviewButtons({ id, status, origin }: { id: string; status: string; origin: string }) {
  const { pending, error, run } = useAct();
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {status === "suggested" ? (
        <>
          <button type="button" className="btn btn-plain" disabled={pending} onClick={() => run(() => reviewEdge(id, "confirmed"))}><Check size={14} aria-hidden />Confirm</button>
          <button type="button" className="btn btn-quiet" disabled={pending} onClick={() => run(() => reviewEdge(id, "rejected"))}><X size={14} aria-hidden />Reject</button>
        </>
      ) : <button type="button" className="btn btn-quiet" disabled={pending} onClick={() => run(() => (origin === "ai" ? reviewEdge(id, "suggested") : deleteEdge(id)))}>{origin === "ai" ? "Undo" : "Remove"}</button>}
      <ErrorText>{error}</ErrorText>
    </span>
  );
}

export function LinkCard({ l }: { l: LinkRow }) {
  const guess = l.status === "suggested";
  const other = l.other.href ? <Link href={l.other.href} className="link font-medium">{l.other.label}</Link> : <span className="font-medium">{l.other.label}</span>;
  return (
    <li className={clsx("px-4 py-3", guess ? "inferred" : "panel")}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-72">{l.outgoing ? <>{l.self && <>{l.self} </>}<span className="text-ink-2">{l.relation}</span> {other}</> : <>{other} <span className="text-ink-2">{l.relation}</span> {l.self ?? "this"}</>}</p>
        <ReviewButtons id={l.id} status={l.status} origin={l.origin} />
      </div>
      {l.rationale && <p className="mt-1.5 max-w-[68ch] text-sm text-ink-2">{l.rationale}</p>}
      {l.evidence.length > 0 && <div className="mt-2.5"><EvidenceList items={l.evidence} compact /></div>}
      {l.origin === "ai" && <div className="mt-2.5 flex flex-wrap items-center gap-3"><InferredTag>{guess ? "Inferred by AI, not confirmed" : "Suggested by AI, confirmed by you"}</InferredTag>{l.strength && <StrengthMark value={l.strength} />}</div>}
    </li>
  );
}

export function AddLink({ from, targets }: { from: { type: "item" | "entry"; id: string }; targets: { type: "item" | "entry" | "node"; id: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run, setError } = useAct();
  if (!open) return <button type="button" className="btn btn-plain" onClick={() => setOpen(true)}><Plus size={14} aria-hidden />Connect</button>;
  const submit = (f: FormData) => {
    const name = String(f.get("target"));
    const t = targets.find((x) => x.label === name);
    if (!t) return setError("Choose a record from the list.");
    run(() => addEdge({ source: from, target: { type: t.type, id: t.id }, relation: String(f.get("relation")) }), () => setOpen(false));
  };
  return (
    <form action={submit} className="panel w-full space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm"><span>This</span><input name="relation" aria-label="Relationship" required defaultValue="relates to" list="relations" className="field w-44 py-1.5" /><datalist id="relations">{["relates to", "supports", "disputes", "extends", "is an example of", "influenced", "responds to"].map((r) => <option key={r} value={r} />)}</datalist>
        <input name="target" aria-label="Record to connect" required list="link-targets" placeholder="Title of a work, note or concept" className="field min-w-56 flex-1 py-1.5" /><datalist id="link-targets">{targets.map((t) => <option key={`${t.type}${t.id}`} value={t.label} />)}</datalist></div>
      <div className="flex items-center gap-2"><button className="btn btn-primary" disabled={pending}>{pending && <Spinner />}Connect</button><button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>Cancel</button><ErrorText>{error}</ErrorText></div>
    </form>
  );
}
