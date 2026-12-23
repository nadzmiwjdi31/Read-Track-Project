"use client";

import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Count } from "@/lib/stats";

const INK = "#4f5661", GRID = "#e6e6e1", NAVY = "#2f4a73";
const tick = { fill: INK, fontSize: 12.5 };

function Tip({ active, payload, label, noun }: { active?: boolean; payload?: { value: number }[]; label?: string; noun: string }) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-md border border-line bg-sheet px-2.5 py-1.5 text-sm shadow-[0_4px_14px_-6px_rgb(35_39_46/0.35)]"><span className="font-semibold">{payload[0].value}</span> {payload[0].value === 1 ? noun.replace(/s$/, "") : noun}<span className="block text-ink-2">{label}</span></div>;
}
const AsTable = ({ data, noun, head }: { data: Count[]; noun: string; head: string }) => (
  <details className="mt-2 text-sm"><summary className="text-ink-3 hover:text-ink">Show as table</summary><table className="mt-2"><thead><tr className="text-left text-ink-2"><th className="pr-8 font-medium">{head}</th><th className="font-medium">{noun[0].toUpperCase() + noun.slice(1)}</th></tr></thead><tbody>{data.map((d) => <tr key={d.label}><td className="pr-8">{d.label}</td><td>{d.n}</td></tr>)}</tbody></table></details>
);

/** Amounts per named category, longest first. */
export function BarList({ data, noun, head, max = 10 }: { data: Count[]; noun: string; head: string; max?: number }) {
  const top = data.slice(0, max);
  if (!top.length) return null;
  const widest = Math.min(190, Math.max(...top.map((d) => d.label.length)) * 7.2 + 12);
  return (
    <div>
      <ResponsiveContainer width="100%" height={top.length * 32 + 8}>
        <BarChart data={top} layout="vertical" margin={{ top: 0, right: 34, bottom: 0, left: 0 }} accessibilityLayer>
          <XAxis type="number" hide domain={[0, "dataMax"]} />
          <YAxis type="category" dataKey="label" width={widest} axisLine={false} tickLine={false} tick={tick} interval={0} tickFormatter={(s: string) => (s.length > 26 ? `${s.slice(0, 25)}…` : s)} />
          <Tooltip cursor={{ fill: "#ebebe6" }} content={<Tip noun={noun} />} />
          <Bar dataKey="n" fill={NAVY} barSize={15} radius={[0, 4, 4, 0]} isAnimationActive={false}><LabelList dataKey="n" position="right" fill="#23272e" fontSize={12.5} /></Bar>
        </BarChart>
      </ResponsiveContainer>
      <AsTable data={data} noun={noun} head={head} />
    </div>
  );
}

/** One amount per month. */
export function MonthColumns({ data, noun }: { data: Count[]; noun: string }) {
  return (
    <div>
      <ResponsiveContainer width="100%" height={190}>
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -22 }} accessibilityLayer>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" axisLine={{ stroke: "#bfc1bd" }} tickLine={false} tick={tick} interval="preserveStartEnd" minTickGap={6} />
          <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={tick} />
          <Tooltip cursor={{ fill: "#ebebe6" }} content={<Tip noun={noun} />} />
          <Bar dataKey="n" fill={NAVY} maxBarSize={22} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
      <AsTable data={data} noun={noun} head="Month" />
    </div>
  );
}
