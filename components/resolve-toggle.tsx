"use client";
import { setResolved } from "@/lib/actions";
import { ErrorText, useAct } from "./client";
export function ResolveToggle({ id, resolved }: { id: string; resolved: boolean }) {
  const { pending, error, run } = useAct();
  return <><button type="button" className="btn btn-plain" disabled={pending} onClick={() => run(() => setResolved(id, !resolved))}>{resolved ? "Reopen question" : "Mark as answered"}</button><ErrorText>{error}</ErrorText></>;
}
