"use client";

import { useState } from "react";
import { respondToInsight } from "@/lib/actions";
import type { Insight } from "@/lib/types";
import { ErrorText, Spinner, useAct } from "./client";
import { EvidenceList, InferredTag, StrengthMark, fmtDate } from "./ui";

export function InsightActions({ i }: { i: Pick<Insight, "id" | "status" | "user_response"> }) {
  const { pending, error, run } = useAct();
  const [writing, setWriting] = useState(false);
  return (
    <div className="mt-3 text-sm">
      {i.user_response && !writing && <p className="mb-2 max-w-[70ch]"><span className="font-semibold">Your reply: </span>{i.user_response}</p>}
      {writing ? (
        <form action={(f) => run(() => respondToInsight(i.id, { user_response: String(f.get("reply")) }), () => setWriting(false))} className="max-w-xl space-y-2">
          <textarea name="reply" aria-label="Your reply" rows={3} className="field text-sm" defaultValue={i.user_response ?? ""} placeholder="Is this fair? What does it miss?" autoFocus /><div className="flex gap-2"><button className="btn btn-primary" disabled={pending}>{pending && <Spinner />}Save reply</button><button type="button" className="btn btn-quiet" onClick={() => setWriting(false)}>Cancel</button></div>
        </form>
      ) : (
        <div className="-ml-2 flex flex-wrap items-center gap-1">
          <button type="button" className="btn btn-quiet" onClick={() => setWriting(true)}>{i.user_response ? "Edit reply" : "Reply"}</button>
          {i.status === "active" ? <><button type="button" className="btn btn-quiet" disabled={pending} onClick={() => run(() => respondToInsight(i.id, { status: "accepted" }))}>Rings true</button><button type="button" className="btn btn-quiet" disabled={pending} onClick={() => run(() => respondToInsight(i.id, { status: "dismissed" }))}>Dismiss</button></>
            : <><span className="px-2 text-ink-2">{i.status === "accepted" ? "You said this rings true" : "Dismissed"}</span><button type="button" className="btn btn-quiet" disabled={pending} onClick={() => run(() => respondToInsight(i.id, { status: "active" }))}>Undo</button></>}
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

/** Every AI observation has the same anatomy: the claim, how strong it is, the words it rests on, and a way to disagree. */
export function InsightCard({ i, children, hideEvidence }: { i: Insight; children?: React.ReactNode; hideEvidence?: boolean }) {
  return (
    <article className="inferred px-5 py-4">
      <h3 className="font-serif text-xl leading-snug font-medium">{i.title}</h3>
      <p className="mt-1.5 max-w-[74ch]">{i.body}</p>
      {children}
      {!hideEvidence && i.evidence.length > 0 && <div className="mt-3.5"><EvidenceList items={i.evidence} compact /></div>}
      <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5"><InferredTag />{i.strength && <StrengthMark value={i.strength} />}<span className="text-xs text-ink-3">{fmtDate(i.created_at)}</span></div>
      {i.payload.strength_reason && <p className="mt-1.5 max-w-[74ch] text-sm text-ink-2">{i.payload.strength_reason}</p>}
      <InsightActions i={i} />
    </article>
  );
}
