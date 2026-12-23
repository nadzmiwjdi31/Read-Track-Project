"use client";
import { Check } from "lucide-react";
import { saveEntry } from "@/lib/actions";
import type { Evidence } from "@/lib/types";
import { ErrorText, useAct } from "./client";

export function SaveQuote({ evidence, saved }: { evidence: Evidence; saved: boolean }) {
  const { pending, error, run } = useAct();
  if (saved) return <span className="inline-flex items-center gap-1 text-good"><Check size={14} aria-hidden />In your commonplace book</span>;
  return <><button type="button" className="link" disabled={pending} onClick={() => run(() => saveEntry({ kind: "quotation", body: evidence.quote, item_id: evidence.item_id, chunk_id: evidence.id, page_ref: evidence.page ? `PDF p. ${evidence.page}` : evidence.locator, tags: [] }))}>{pending ? "Saving" : "Save to commonplace book"}</button><ErrorText>{error}</ErrorText></>;
}
