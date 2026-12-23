"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import clsx from "clsx";

export type FilterDef = { name: string; label: string; options: { value: string; label: string }[] };

/** One row of controls that writes to the URL, so a filtered view can be bookmarked and survives a reload. */
export function Filters({ defs, search, children }: { defs: FilterDef[]; search?: string; children?: React.ReactNode }) {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const [pending, start] = useTransition();
  const set = (name: string, value: string) => {
    const p = new URLSearchParams(params);
    if (value) p.set(name, value); else p.delete(name);
    p.delete("page");
    start(() => router.replace(p.size ? `${path}?${p}` : path, { scroll: false }));
  };
  const active = [...defs.map((d) => d.name), ...(search ? ["q"] : [])].some((n) => params.get(n));
  return (
    <div className={clsx("mb-6 flex flex-wrap items-center gap-2 transition-opacity", pending && "opacity-60")}>
      {search && (
        <form className="min-w-52 flex-1 sm:max-w-72" action={(f) => set("q", String(f.get("q")).trim())}>
          <input key={params.get("q") ?? ""} name="q" type="search" defaultValue={params.get("q") ?? ""} placeholder={search} aria-label={search} className="field py-1.5 text-sm" />
        </form>
      )}
      {defs.map((d) => (
        <select key={d.name} aria-label={d.label} value={params.get(d.name) ?? ""} onChange={(e) => set(d.name, e.target.value)} className="field w-auto max-w-56 py-1.5 text-sm">
          <option value="">{d.label}</option>
          {d.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ))}
      {active && <button type="button" className="btn btn-quiet" onClick={() => { const p = new URLSearchParams(params); [...defs.map((d) => d.name), "q"].forEach((n) => p.delete(n)); start(() => router.replace(p.size ? `${path}?${p}` : path, { scroll: false })); }}>Clear</button>}
      {children}
    </div>
  );
}
