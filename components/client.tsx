"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoaderCircle, Sparkles, Trash2, X } from "lucide-react";
import clsx from "clsx";
import type { Result } from "@/lib/actions";

/** Runs a server action with pending and error state. */
export function useAct() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = <T,>(fn: () => Promise<Result<T>>, then?: (data: T) => void) =>
    start(async () => {
      setError(null);
      try {
        const r = await fn();
        if (r.ok) then?.(r.data);
        else setError(r.error);
      } catch {
        setError("The server could not be reached. Check your connection and try again.");
      }
    });
  return { pending, error, run, setError };
}

export const ErrorText = ({ children }: { children: React.ReactNode }) => (children ? <p role="alert" className="text-sm text-bad">{children}</p> : null);
export const Spinner = () => <LoaderCircle size={15} className="animate-spin" aria-hidden />;

/** Asks for a second click instead of opening a dialogue. */
export function ConfirmButton({ label, confirm, action, onDone, iconOnly }: { label: string; confirm: string; action: () => Promise<Result<unknown>>; onDone?: string; iconOnly?: boolean }) {
  const [armed, setArmed] = useState(false);
  const { pending, error, run } = useAct();
  const router = useRouter();
  if (!armed) return <button type="button" className={clsx("btn btn-quiet", iconOnly && "px-1.5")} onClick={() => setArmed(true)} aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined}><Trash2 size={14} aria-hidden />{!iconOnly && label}</button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" autoFocus className="btn btn-danger" disabled={pending} onClick={() => run(action, () => (onDone ? router.push(onDone) : setArmed(false)))}>{pending && <Spinner />}{confirm}</button>
      <button type="button" className="btn btn-quiet" onClick={() => setArmed(false)}>Keep</button>
      <ErrorText>{error}</ErrorText>
    </span>
  );
}

const describe: Record<string, (r: Record<string, number>) => string> = {
  observe: (r) => `${r.found ? `${r.found} ${r.found === 1 ? "observation" : "observations"} saved.` : "Nothing was found that your notes clearly support."}${r.discarded ? ` ${r.discarded} discarded because the quoted evidence could not be found in your notes.` : ""}`,
  connections: (r) => (r.added ? `${r.added} new ${r.added === 1 ? "suggestion" : "suggestions"} to review.` : "No new connections were found."),
  develop: (r) => `Done. ${r.connections} ${r.connections === 1 ? "connection" : "connections"} suggested.`,
};

/** Starts an AI task, shows how long it has been running, and refreshes the page when it finishes. */
export function AiButton({ task, body, label, busy, configured, primary, onDone }: { task: string; body?: object; label: string; busy: string; configured: boolean; primary?: boolean; onDone?: (r: Record<string, unknown>) => void }) {
  const [seconds, setSeconds] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const router = useRouter();
  const running = seconds !== null;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setSeconds((s) => (s ?? 0) + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  async function go() {
    setSeconds(0); setError(null); setNote(null);
    try {
      const res = await fetch(`/api/ai/${task}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setNote(describe[task]?.(json) ?? null);
      onDone?.(json);
      router.refresh();
    } catch (e) {
      setError(e instanceof TypeError ? "The server could not be reached. Check your connection and try again." : e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setSeconds(null);
    }
  }
  if (!configured) return <NeedsKey label={label} />;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <button type="button" className={clsx("btn", primary ? "btn-primary" : "btn-plain")} disabled={running} onClick={go}>
        {running ? <Spinner /> : <Sparkles size={14} aria-hidden />}
        {running ? `${busy} ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : label}
      </button>
      {note && <span role="status" className="text-sm text-ink-2">{note}</span>}
      <ErrorText>{error}</ErrorText>
    </span>
  );
}

export const NeedsKey = ({ label }: { label: string }) => (
  <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
    <button type="button" className="btn btn-plain" disabled><Sparkles size={14} aria-hidden />{label}</button>
    <Link href="/settings#ai" className="link text-sm">Needs an API key</Link>
  </span>
);

/** Comma- or Enter-separated values with removable chips. */
export function TagInput({ id, value, onChange, placeholder, suggestions = [] }: { id: string; value: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: string[] }) {
  const [draft, setDraft] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const add = (s: string) => {
    const next = s.split(",").map((x) => x.trim()).filter((x) => x && !value.some((v) => v.toLowerCase() === x.toLowerCase()));
    if (next.length) onChange([...value, ...next]);
    setDraft("");
  };
  return (
    <div className="field flex flex-wrap items-center gap-1.5 focus-within:border-navy-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-navy-2" onClick={() => ref.current?.focus()}>
      {value.map((v) => (
        <span key={v} className="inline-flex items-center gap-1 rounded-[4px] bg-rail py-0.5 pr-1 pl-2 text-sm">{v}
          <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))} className="rounded p-0.5 text-ink-3 hover:bg-line hover:text-ink"><X size={12} /></button>
        </span>
      ))}
      <input ref={ref} id={id} list={suggestions.length ? `${id}-list` : undefined} value={draft} placeholder={value.length ? "" : placeholder} className="min-w-28 flex-1 bg-transparent outline-none focus-visible:outline-none"
        onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value) : setDraft(e.target.value))} onBlur={() => draft && add(draft)}
        onKeyDown={(e) => { if (e.key === "Enter" && draft) { e.preventDefault(); add(draft); } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1)); }} />
      {suggestions.length > 0 && <datalist id={`${id}-list`}>{suggestions.filter((s) => !value.includes(s)).map((s) => <option key={s} value={s} />)}</datalist>}
    </div>
  );
}

export const Label = ({ htmlFor, children, hint }: { htmlFor: string; children: React.ReactNode; hint?: string }) => (
  <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-ink">{children}{hint && <span className="ml-2 font-normal text-ink-3">{hint}</span>}</label>
);
