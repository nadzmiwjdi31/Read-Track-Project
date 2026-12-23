"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, SlidersHorizontal } from "lucide-react";
import { saveSettings } from "@/lib/actions";
import { WIDGETS, type WidgetId } from "@/lib/widgets";
import { ErrorText, Spinner, useAct } from "./client";

export function Customise({ initial }: { initial: { id: WidgetId; on: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(initial);
  const { pending, error, run } = useAct();
  const move = (i: number, by: number) => { const l = [...list]; [l[i], l[i + by]] = [l[i + by], l[i]]; setList(l); };
  if (!open) return <button type="button" className="btn btn-plain" onClick={() => { setList(initial); setOpen(true); }}><SlidersHorizontal size={14} aria-hidden />Customise</button>;
  return (
    <div className="panel mt-1 w-full p-5">
      <h2 className="mb-3">Choose what appears here</h2>
      <ul className="grid gap-x-10 sm:grid-cols-2">{list.map((w, i) => (
        <li key={w.id} className="flex items-center gap-2 border-b border-line py-1 text-sm"><label className="flex flex-1 items-center gap-2.5"><input type="checkbox" className="accent-navy" checked={w.on} onChange={(e) => setList(list.map((x) => (x.id === w.id ? { ...x, on: e.target.checked } : x)))} />{WIDGETS[w.id]}</label>
          <button type="button" className="btn btn-quiet px-1.5" disabled={i === 0} aria-label={`Move ${WIDGETS[w.id]} up`} onClick={() => move(i, -1)}><ArrowUp size={14} /></button><button type="button" className="btn btn-quiet px-1.5" disabled={i === list.length - 1} aria-label={`Move ${WIDGETS[w.id]} down`} onClick={() => move(i, 1)}><ArrowDown size={14} /></button></li>))}</ul>
      <div className="mt-4 flex items-center gap-2"><button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => saveSettings({ dashboard_widgets: list }), () => setOpen(false))}>{pending && <Spinner />}Save layout</button><button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>Cancel</button><ErrorText>{error}</ErrorText></div>
    </div>
  );
}
