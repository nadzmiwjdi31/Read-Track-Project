"use client";
import { loadDemo, removeDemo } from "@/lib/actions";
import { ErrorText, Spinner, useAct } from "./client";

export function DemoButton({ remove }: { remove?: boolean }) {
  const { pending, error, run } = useAct();
  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <button type="button" className="btn btn-plain" disabled={pending} onClick={() => run(remove ? removeDemo : loadDemo)}>{pending && <Spinner />}{remove ? "Remove demonstration data" : "Load demonstration data"}</button>
      <ErrorText>{error}</ErrorText>
    </span>
  );
}
