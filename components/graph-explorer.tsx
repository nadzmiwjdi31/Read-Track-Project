"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { forceCollide, forceX, forceY } from "d3-force";
import { Maximize2, Plus, X } from "lucide-react";
import clsx from "clsx";
import { findPath, indirect, neighbours, type GKind, type GLink, type GNode, type Graph } from "@/lib/graph";
import { NODE_TYPES } from "@/lib/constants";
import { addEdge, deleteNode, saveNode, updateNode } from "@/lib/actions";
import { ConfirmButton, ErrorText, Label, Spinner, useAct } from "./client";
import { ReviewButtons } from "./links";
import { DemoTag, EvidenceList, InferredTag } from "./ui";

const ForceGraph = dynamic(() => import("react-force-graph-2d"), { ssr: false, loading: () => <p className="p-6 text-sm text-ink-3">Drawing the graph</p> });

const KINDS: Record<GKind, { label: string; colour: string; shape: "square" | "circle" | "ring" | "hexagon" | "triangle" | "diamond" | "diamond-ring" }> = {
  source: { label: "Sources", colour: "#1d3150", shape: "square" },
  person: { label: "People", colour: "#4f5661", shape: "ring" },
  concept: { label: "Concepts and tags", colour: "#5d6f8c", shape: "circle" },
  theory: { label: "Political theories", colour: "#5d6f8c", shape: "hexagon" },
  event: { label: "Historical events", colour: "#6d6a5f", shape: "triangle" },
  personal: { label: "Your own ideas", colour: "#2f6146", shape: "diamond" },
  quotation: { label: "Quotations", colour: "#2f6146", shape: "diamond-ring" },
};
type Sim = GNode & { id: string; x?: number; y?: number };
type SimLink = Omit<GLink, "source" | "target"> & { source: string | Sim; target: string | Sim };

function shape(ctx: CanvasRenderingContext2D, kind: GKind, x: number, y: number, r: number, scale: number) {
  const { colour, shape: s } = KINDS[kind];
  ctx.beginPath();
  if (s === "square") ctx.rect(x - r * 0.88, y - r * 0.88, r * 1.76, r * 1.76);
  else if (s === "circle" || s === "ring") ctx.arc(x, y, r, 0, 2 * Math.PI);
  else {
    const n = s === "hexagon" ? 6 : s === "triangle" ? 3 : 4, k = s === "triangle" ? 1.25 : 1.15;
    for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI - Math.PI / 2; ctx.lineTo(x + Math.cos(a) * r * k, y + Math.sin(a) * r * k); }
    ctx.closePath();
  }
  const hollow = s === "ring" || s === "diamond-ring";
  ctx.fillStyle = hollow ? "#fdfdfb" : colour;
  ctx.fill();
  ctx.lineWidth = (hollow ? 2 : 1.2) / Math.max(scale, 0.7);
  ctx.strokeStyle = hollow ? colour : "#fdfdfb";
  ctx.stroke();
}

function Glyph({ kind }: { kind: GKind }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = ref.current?.getContext("2d"); if (c) { c.setTransform(2, 0, 0, 2, 0, 0); c.clearRect(0, 0, 16, 16); shape(c, kind, 8, 8, 5.5, 1); } }, [kind]);
  return <canvas ref={ref} width={32} height={32} className="h-4 w-4 shrink-0" aria-hidden />;
}

export function GraphExplorer({ graph, focus }: { graph: Graph; focus: string | null }) {
  const [kinds, setKinds] = useState<Set<GKind>>(new Set(Object.keys(KINDS) as GKind[]));
  const [subject, setSubject] = useState(""), [author, setAuthor] = useState("");
  const [inferred, setInferred] = useState(true);
  const [picked, setPicked] = useState<string | null>(() => graph.nodes.find((n) => n.key === focus || n.key === `t:${focus}`)?.key ?? null);
  const [target, setTarget] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [size, setSize] = useState({ w: 800, h: 620 });
  const box = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fg = useRef<any>(undefined);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const shown: Graph = useMemo(() => {
    let links = graph.links.filter((l) => inferred || l.basis !== "inferred");
    let keep = new Set(graph.nodes.filter((n) => kinds.has(n.kind)).map((n) => n.key));
    if (subject || author) {
      // Keep matching sources and notes, plus whatever they connect to directly.
      const core = new Set(graph.nodes.filter((n) => (!subject || n.subject === subject) && (!author || n.authors.includes(author) || (n.kind === "person" && n.label === author)) && (n.ref?.type !== "node")).map((n) => n.key));
      const near = new Set(core);
      for (const l of links) { if (core.has(l.source)) near.add(l.target); if (core.has(l.target)) near.add(l.source); }
      keep = new Set([...keep].filter((k) => near.has(k)));
    }
    links = links.filter((l) => keep.has(l.source) && keep.has(l.target));
    return { nodes: graph.nodes.filter((n) => keep.has(n.key)), links };
  }, [graph, kinds, subject, author, inferred]);

  // The simulation mutates its input, so it gets copies. Positions carry over between filter changes.
  const pos = useRef(new Map<string, Sim>());
  const data = useMemo(() => {
    const nodes = shown.nodes.map((n): Sim => { const p = pos.current.get(n.key); return { ...n, id: n.key, x: p?.x, y: p?.y }; });
    pos.current = new Map(nodes.map((n) => [n.key, n]));
    return { nodes, links: shown.links.map((l): SimLink => ({ ...l })) };
  }, [shown]);

  const nb = useMemo(() => neighbours(shown), [shown]);
  const byKey = useMemo(() => new Map(graph.nodes.map((n) => [n.key, n])), [graph]);
  const sel = picked ? (byKey.get(picked) ?? null) : null;
  const path = useMemo(() => (picked && target ? findPath(shown, picked, target) : null), [shown, picked, target]);
  const lit = useMemo(() => {
    if (path) return new Set(path);
    const c = hover ?? picked;
    return c && nb.has(c) ? new Set([c, ...nb.get(c)!.keys()]) : null;
  }, [path, hover, picked, nb]);

  const radius = (n: GNode) => 3.6 + Math.min(7.5, Math.sqrt(n.degree) * 1.7);
  const tune = useCallback(() => {
    const g = fg.current;
    if (!g) return;
    g.d3Force("charge").strength(-130).distanceMax(420);
    g.d3Force("link").distance(54);
    g.d3Force("x", forceX(0).strength(0.05));
    g.d3Force("y", forceY(0).strength(0.065));
    g.d3Force("collide", forceCollide((n) => radius(n as unknown as GNode) + 5));
  }, []);

  const pick = (k: string | null) => {
    setPicked(k); setTarget(null); setAdding(false);
    const n = k ? pos.current.get(k) : null;
    if (n?.x !== undefined) fg.current?.centerAt(n.x, n.y, 500);
  };
  const subjects = [...new Set(graph.nodes.map((n) => n.subject).filter((s): s is string => Boolean(s)))].sort();
  const authors = [...new Set(graph.nodes.filter((n) => n.kind === "source").flatMap((n) => n.authors))].sort();
  const top = [...shown.nodes].filter((n) => ["concept", "theory", "event"].includes(n.kind)).sort((a, b) => b.degree - a.degree).slice(0, 12);
  const count = (k: GKind) => graph.nodes.filter((n) => n.kind === k).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <form className="min-w-52 flex-1 sm:max-w-72" action={(f) => { const v = String(f.get("find")).trim().toLowerCase(); const n = graph.nodes.find((x) => x.label.toLowerCase() === v) ?? graph.nodes.find((x) => x.label.toLowerCase().includes(v)); if (n && v) pick(n.key); }}>
          <input name="find" list="graph-nodes" type="search" className="field py-1.5 text-sm" placeholder="Find a node" aria-label="Find a node" /><datalist id="graph-nodes">{graph.nodes.map((n) => <option key={n.key} value={n.label} />)}</datalist>
        </form>
        <select aria-label="Subject" className="field w-auto max-w-56 py-1.5 text-sm" value={subject} onChange={(e) => setSubject(e.target.value)}><option value="">All subjects</option>{subjects.map((s) => <option key={s}>{s}</option>)}</select>
        <select aria-label="Author" className="field w-auto max-w-56 py-1.5 text-sm" value={author} onChange={(e) => setAuthor(e.target.value)}><option value="">All authors</option>{authors.map((s) => <option key={s}>{s}</option>)}</select>
        <button type="button" className="btn btn-plain" onClick={() => { setAdding(true); setPicked(null); }}><Plus size={14} aria-hidden />Add a concept</button>
      </div>
      <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
        <legend className="sr-only">Show</legend>
        {(Object.keys(KINDS) as GKind[]).filter((k) => count(k)).map((k) => <label key={k} className={clsx("flex items-center gap-1.5", !kinds.has(k) && "text-ink-3")}><input type="checkbox" className="accent-navy" checked={kinds.has(k)} onChange={(e) => { const s = new Set(kinds); if (e.target.checked) s.add(k); else s.delete(k); setKinds(s); }} /><Glyph kind={k} />{KINDS[k].label} <span className="text-ink-3">{count(k)}</span></label>)}
        <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-navy" checked={inferred} onChange={(e) => setInferred(e.target.checked)} /><svg width="22" height="8" aria-hidden><line x1="0" y1="4" x2="22" y2="4" stroke="#bd9a5c" strokeWidth="2" strokeDasharray="4 3" /></svg>Inferred by AI <span className="text-ink-3">{graph.links.filter((l) => l.basis === "inferred").length}</span></label>
      </fieldset>

      <div className="grid gap-5 lg:grid-cols-[1fr_330px]">
        <div ref={box} className="panel relative h-[62vh] min-h-[440px] overflow-hidden" role="img" aria-label={`Graph of ${shown.nodes.length} records and ${shown.links.length} links. The panel beside it lists the same information as text.`}>
          <ForceGraph ref={fg} width={size.w} height={size.h} graphData={data} cooldownTicks={140} warmupTicks={60} d3VelocityDecay={0.32} minZoom={0.3} maxZoom={6}
            onEngineTick={() => { if (!fg.current?.__tuned) { fg.current.__tuned = true; tune(); fg.current.d3ReheatSimulation(); } }}
            onEngineStop={() => { if (fg.current && !fg.current.__fitted) { fg.current.__fitted = true; fg.current.zoomToFit(400, 40); } }}
            nodeLabel={() => ""} onNodeClick={(n) => pick((n as Sim).key)} onNodeHover={(n) => setHover((n as Sim | null)?.key ?? null)} onBackgroundClick={() => pick(null)}
            nodePointerAreaPaint={(n, colour, ctx) => { const s = n as Sim; ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(s.x!, s.y!, radius(s) + 4, 0, 2 * Math.PI); ctx.fill(); }}
            linkWidth={(l) => (lit && !(lit.has(((l as SimLink).source as Sim).key) && lit.has(((l as SimLink).target as Sim).key)) ? 0.5 : 1.3)}
            linkColor={(l) => { const k = l as SimLink, on = !lit || (lit.has((k.source as Sim).key) && lit.has((k.target as Sim).key)); return on ? (k.basis === "inferred" ? "#bd9a5c" : k.basis === "confirmed" ? "#1d3150" : "#a9aeb6") : "#e6e6e1"; }}
            linkLineDash={(l) => ((l as SimLink).basis === "inferred" ? [4, 3] : null)}
            nodeCanvasObject={(n, ctx, scale) => {
              const s = n as Sim, r = radius(s), on = !lit || lit.has(s.key);
              ctx.globalAlpha = on ? 1 : 0.16;
              if (s.key === picked) { ctx.beginPath(); ctx.arc(s.x!, s.y!, r + 4.5, 0, 2 * Math.PI); ctx.fillStyle = "#c9d5e6"; ctx.fill(); }
              shape(ctx, s.kind, s.x!, s.y!, r, scale);
              const always = lit && on && lit.size < 30 && s.kind !== "quotation";
              if (always || s.key === hover || s.key === picked || (on && (s.degree >= 5 || scale > 1.7) && s.kind !== "quotation")) {
                const px = Math.max(11 / scale, 2.4);
                ctx.font = `${s.key === picked ? 600 : 500} ${px}px "Public Sans Variable", sans-serif`;
                ctx.textAlign = "center"; ctx.textBaseline = "top";
                const t = s.label.length > 34 ? `${s.label.slice(0, 33).trimEnd()}…` : s.label;
                ctx.lineWidth = 3 / scale; ctx.strokeStyle = "#fdfdfb"; ctx.lineJoin = "round";
                ctx.strokeText(t, s.x!, s.y! + r + 3); ctx.fillStyle = "#23272e"; ctx.fillText(t, s.x!, s.y! + r + 3);
              }
              ctx.globalAlpha = 1;
            }} />
          <button type="button" className="btn btn-plain absolute right-3 bottom-3" onClick={() => fg.current?.zoomToFit(500, 40)}><Maximize2 size={14} aria-hidden />Fit</button>
          {shown.nodes.length === 0 && <p className="absolute inset-0 grid place-items-center text-ink-3">Nothing matches these filters.</p>}
        </div>

        <aside className="lg:max-h-[62vh] lg:min-h-[440px] lg:overflow-y-auto" aria-live="polite">
          {adding ? <NodeForm onClose={() => setAdding(false)} /> : sel ? (
            <Details key={sel.key} n={sel} graph={shown} nb={nb.get(sel.key)} byKey={byKey} pick={pick} target={target} setTarget={setTarget} path={path} onClose={() => pick(null)} />
          ) : (
            <div className="space-y-5">
              <p className="text-ink-2">Select a node to see what it connects to and why. Solid lines come from your records or were confirmed by you. Dashed lines are AI suggestions you have not reviewed.</p>
              {top.length > 0 && <div><h2 className="mb-2">Most connected ideas</h2><ol className="divide-y divide-line border-y border-line">{top.map((n) => <li key={n.key}><button type="button" className="flex w-full items-center gap-2.5 py-2 text-left hover:text-navy" onClick={() => pick(n.key)}><Glyph kind={n.kind} /><span className="min-w-0 flex-1">{n.label}</span><span className="text-sm text-ink-3 tabular-nums">{n.degree}</span></button></li>)}</ol></div>}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function Details({ n, graph, nb, byKey, pick, target, setTarget, path, onClose }: { n: GNode; graph: Graph; nb: Map<string, GLink[]> | undefined; byKey: Map<string, GNode>; pick: (k: string) => void; target: string | null; setTarget: (k: string | null) => void; path: string[] | null; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  const act = useAct();
  const far = indirect(graph, n.key);
  const rows = [...(nb ?? [])].sort((a, b) => (byKey.get(b[0])?.degree ?? 0) - (byKey.get(a[0])?.degree ?? 0));
  const Go = ({ k }: { k: string }) => <button type="button" className="link text-left" onClick={() => pick(k)}>{byKey.get(k)?.label}</button>;
  if (editing && n.ref?.type === "node") return <NodeForm node={n} onClose={() => setEditing(false)} />;
  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-start justify-between gap-2"><p className="flex items-center gap-2 text-sm text-ink-2"><Glyph kind={n.kind} />{KINDS[n.kind].label.replace(/s$/, "").replace("Concepts and tag", "Concept").replace("People", "Person").replace("theorie", "theory").replace("Your own idea", "Your idea")}{n.demo && <DemoTag />}</p><button type="button" className="btn btn-quiet px-1.5" aria-label="Close details" onClick={onClose}><X size={16} /></button></div>
        <h2 className="mt-1">{n.label}</h2>{n.sub && <p className="mt-0.5 text-sm text-ink-2">{n.sub}</p>}
        {n.description && <p className="mt-2 line-clamp-6 text-sm">{n.description}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {n.href && <Link href={n.href} className="btn btn-plain">Open</Link>}
          {n.ref?.type === "node" ? <><button type="button" className="btn btn-plain" onClick={() => setEditing(true)}>Edit</button><ConfirmButton label="Delete" confirm="Delete concept" action={deleteNode.bind(null, n.ref.id)} /></>
            : !n.ref && <button type="button" className="btn btn-plain" disabled={act.pending} onClick={() => act.run(() => saveNode({ type: n.kind === "person" ? "person" : "concept", label: n.label, description: "" }))}>Describe this {n.kind === "person" ? "person" : "concept"}</button>}
          <ErrorText>{act.error}</ErrorText>
        </div>
      </div>

      <div><h3 className="mb-1.5">Connected to {rows.length}</h3>
        <ul className="divide-y divide-line border-y border-line text-sm">
          {rows.map(([k, links]) => <li key={k} className="py-2">{links.map((l) => (
            <div key={l.id}>
              <span className="text-ink-2">{l.source === n.key ? `${l.relation} ` : ""}</span><Go k={k} />{l.source !== n.key && <span className="text-ink-2"> {l.relation} this</span>}
              {l.basis === "inferred" && <div className="inferred mt-1.5 space-y-2 p-2.5"><InferredTag>Inferred by AI, {l.strength} evidence</InferredTag>{l.rationale && <p className="text-ink-2">{l.rationale}</p>}<EvidenceList items={l.evidence} compact />{l.edgeId && <ReviewButtons id={l.edgeId} status="suggested" origin="ai" />}</div>}
            </div>))}</li>)}
          {rows.length === 0 && <li className="py-2 text-ink-3">No links with the current filters.</li>}
        </ul>
      </div>

      {far.length > 0 && <div><h3 className="mb-1.5">Two steps away</h3><ul className="space-y-1.5 text-sm">{far.map((f) => <li key={f.key}><Go k={f.key} /> <span className="text-ink-2">through {f.via.slice(0, 2).map((v) => byKey.get(v)?.label).join(" and ")}{f.via.length > 2 && ` and ${f.via.length - 2} more`}</span></li>)}</ul></div>}

      <div><Label htmlFor="route">Find a route to</Label>
        <select id="route" className="field py-1.5 text-sm" value={target ?? ""} onChange={(e) => setTarget(e.target.value || null)}><option value="">Choose a node</option>{graph.nodes.filter((x) => x.key !== n.key).sort((a, b) => a.label.localeCompare(b.label)).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select>
        {target && (path ? <ol className="mt-2 space-y-1 text-sm">{path.map((k, i) => <li key={k}>{i > 0 && <span className="text-ink-3">then </span>}<Go k={k} /></li>)}</ol> : <p className="mt-2 text-sm text-ink-2">No route joins these two with the current filters.</p>)}
      </div>
      {n.ref && <Connect n={n} graph={graph} />}
    </div>
  );
}

function Connect({ n, graph }: { n: GNode; graph: Graph }) {
  const { pending, error, run } = useAct();
  const options = graph.nodes.filter((x) => x.ref && x.key !== n.key).sort((a, b) => a.label.localeCompare(b.label));
  return (
    <form key={n.key} className="space-y-2" action={(f) => { const t = options.find((o) => o.key === f.get("to")); if (t?.ref) run(() => addEdge({ source: n.ref!, target: t.ref!, relation: String(f.get("relation")) })); }}>
      <h3>Add a connection</h3><input name="relation" required aria-label="Relationship" defaultValue="relates to" className="field py-1.5 text-sm" />
      <select name="to" required aria-label="Connect to" className="field py-1.5 text-sm" defaultValue=""><option value="" disabled>Choose a record</option>{options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
      <button className="btn btn-plain" disabled={pending}>{pending && <Spinner />}Connect</button><ErrorText>{error}</ErrorText>
    </form>
  );
}

function NodeForm({ node, onClose }: { node?: GNode; onClose: () => void }) {
  const { pending, error, run } = useAct();
  const submit = (f: FormData) => {
    const v = { type: String(f.get("type")), label: String(f.get("label")), description: String(f.get("description")) };
    if (node?.ref) run(() => updateNode(node.ref!.id, v), onClose); else run(() => saveNode(v), onClose);
  };
  return (
    <form action={submit} className="space-y-3"><h2>{node ? "Edit concept" : "Add to the graph"}</h2>
      <div><Label htmlFor="n-label">Name</Label><input id="n-label" name="label" required className="field" defaultValue={node?.label} /></div>
      <div><Label htmlFor="n-type">Kind</Label><select id="n-type" name="type" className="field" defaultValue={node?.kind}>{Object.entries(NODE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div><Label htmlFor="n-desc">Description</Label><textarea id="n-desc" name="description" rows={4} className="field" defaultValue={node?.description ?? ""} /></div>
      <div className="flex items-center gap-2"><button className="btn btn-primary" disabled={pending}>{pending && <Spinner />}Save</button><button type="button" className="btn btn-quiet" onClick={onClose}>Cancel</button></div><ErrorText>{error}</ErrorText>
    </form>
  );
}
