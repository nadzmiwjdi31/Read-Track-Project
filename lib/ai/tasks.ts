import "server-only";
import { z } from "zod";
import { ANALYSIS_SECTIONS, BIASES, DIMENSIONS, POSITION_KINDS, OWN_VOICE, type AnalysisSection, type Dimension } from "../constants";
import { embed, toVec } from "../embed";
import { verifyWork } from "../catalogue";
import { fetchAll, must, type DB } from "../supabase/server";
import type { Chunk, Edge, EntryWithItem, Evidence, InsightKind, Item } from "../types";
import { AiError, HOUSE_RULES, structured } from "./client";
import { ENTRY_COLS, ITEM_COLS, esc, loadCorpus, loadEntries, loadItems, writeEntries, writeLibrary, type Coverage } from "./corpus";
import { RefBook } from "./refs";

const Ev = z.array(z.object({
  ref: z.string().describe("Label of the record, such as E4, P12 or S3"),
  quote: z.string().describe("Words copied exactly from that record, one or two sentences at most"),
}));
const Strength = z.enum(["weak", "moderate", "strong"]);
const Work = z.object({ kind: z.enum(["book", "article", "paper", "report"]), title: z.string(), author: z.string(), year: z.string().nullable(), why: z.string() });

type Finding = { kind: InsightKind; title: string; body: string; strength?: "weak" | "moderate" | "strong" | null; topic?: string | null; payload?: object; evidence: Evidence[] };

/** Replaces unreviewed results of the same kind. Anything you accepted, dismissed or replied to is kept. */
async function saveInsights(db: DB, runId: string, kinds: InsightKind[], rows: Finding[], topic?: string) {
  if (rows.length) must({ ...(await db.from("insights").insert(rows.map((r) => ({ strength: null, topic: null, payload: {}, ...r, run_id: runId })))), data: true });
  let old = db.from("insights").delete().in("kind", kinds).eq("status", "active").is("user_response", null).neq("run_id", runId);
  if (topic !== undefined) old = old.eq("topic", topic);
  must({ ...(await old), data: true });
}

const needEntries = (n: number, min: number, what: string) => {
  if (n < min) throw new AiError(`There is not enough written yet: this needs at least ${min} ${what}, and you have ${n}.`);
};

// ───────────────────────── reading assistant ─────────────────────────

const Loc = { ref: z.string().describe("Passage label, such as P12"), quote: z.string().describe("Exact words from that passage supporting this") };
const SECTION_SCHEMAS = {
  summary: z.object({ overview: z.string().describe("Two or three paragraphs"), central_claim: z.string(), audience: z.string().nullable() }),
  arguments: z.array(z.object({ claim: z.string(), reasoning: z.string().describe("How the author supports it"), evidence_quality: z.string().describe("What the support does and does not establish"), ...Loc })),
  concepts: z.array(z.object({ term: z.string(), explanation: z.string().describe("Plain explanation for a reader new to it"), use: z.string().describe("How this author uses it"), ...Loc })),
  quotations: z.array(z.object({ significance: z.string(), ...Loc })),
  assumptions: z.array(z.object({ assumption: z.string(), why_it_matters: z.string(), stated: z.boolean().describe("True if the author states it, false if it is implied"), ...Loc })),
  methodology: z.object({ approach: z.string(), sources_used: z.string(), limitations: z.array(z.object({ limitation: z.string(), acknowledged: z.boolean().describe("True if the author acknowledges it") })), ...Loc }),
  questions: z.array(z.object({ question: z.string(), purpose: z.string() })),
};
const SECTION_GUIDE: Record<Exclude<AnalysisSection, "connections">, string> = {
  summary: "summary: what the work says, in its own order of importance.",
  arguments: "arguments: the four to eight arguments that carry the work.",
  concepts: "concepts: the ideas a reader must understand to follow it, including the difficult ones.",
  quotations: "quotations: six to ten passages worth keeping, chosen for significance and spread across the work.",
  assumptions: "assumptions: what the author takes for granted, stated or not.",
  methodology: "methodology: how the author reaches conclusions, and the limits of that approach. Essays and philosophy have a method too.",
  questions: "questions: five to eight discussion questions that cannot be answered by looking something up.",
};

export const loadChunks = (db: DB, itemId: string) =>
  fetchAll<Chunk>((a, b) => db.from("chunks").select("id, item_id, idx, page, locator, content").eq("item_id", itemId).order("idx").range(a, b));

/** About 700,000 tokens, which leaves room for the answer within the model's context. */
export const MAX_DOC_CHARS = 2_400_000;

export const place = (c: { page: number | null; locator: string | null }) => (c.page ? `PDF p. ${c.page}` : c.locator);

export async function analyseDocument(db: DB, item: Item, sections: AnalysisSection[], range?: { from: number; to: number }) {
  const all = await loadChunks(db, item.id);
  if (all.length === 0) throw new AiError("There is no text to analyse. Upload the document, or add a link to a readable page.");
  const chunks = range ? all.filter((c) => c.page !== null && c.page >= range.from && c.page <= range.to) : all;
  if (chunks.length === 0) throw new AiError("No text was found on those pages.");
  if (chunks.reduce((n, c) => n + c.content.length, 0) > MAX_DOC_CHARS) throw new AiError("This document is too long to read in one pass. Choose a page range and analyse it in parts.");

  const textual = sections.filter((s): s is keyof typeof SECTION_SCHEMAS => s !== "connections");
  const saved: AnalysisSection[] = [];
  if (textual.length) {
    const book = new RefBook();
    const body = chunks.map((c) => {
      const a = book.add("P", { type: "chunk", id: c.id, item_id: item.id, label: item.title, date: null, page: c.page, locator: c.locator, text: c.content });
      return `[${a}${place(c) ? ` | ${place(c)}` : ""}]\n${c.content}`;
    }).join("\n\n");
    const schema = z.object(Object.fromEntries(textual.map((s) => [s, SECTION_SCHEMAS[s]])));
    const { data, runId, model } = await structured(db, {
      task: "analyse_document", schema, scope: { item_id: item.id, sections: textual, passages: chunks.length, of: all.length },
      system: `${HOUSE_RULES}\n\nYou are reading one document closely on the reader's behalf. Describe the author's position fairly before assessing it, and keep the two apart.`,
      content: [
        { type: "text", text: `<document title="${esc(item.title)}"${item.authors.length ? ` author="${esc(item.authors.join(", "))}"` : ""}>\n${body}\n</document>`, cache_control: { type: "ephemeral" } },
        { type: "text", text: `Produce these parts:\n${textual.map((s) => `- ${SECTION_GUIDE[s]}`).join("\n")}\n\nEvery ref is a passage label from the document and every quote is copied exactly from that passage.` },
      ],
    });
    for (const s of textual) {
      const { content, dropped } = locate((data as Record<string, unknown>)[s], book);
      must({ ...(await db.from("analyses").upsert(
        { item_id: item.id, section: s, content, model, run_id: runId, coverage: { chunks: chunks.length, total: all.length, dropped, range: range ?? null }, created_at: new Date().toISOString() },
        { onConflict: "item_id,section" })), data: true });
      saved.push(s);
    }
  }
  if (sections.includes("connections")) {
    await connectItem(db, item, chunks);
    saved.push("connections");
  }
  return { saved };
}

/** Turns {ref, quote} into a checked page reference. Quotations that are not in the passage are removed. */
export function locate(value: unknown, book: RefBook): { content: unknown; dropped: number } {
  let dropped = 0;
  const one = (o: Record<string, unknown>) => {
    if (typeof o.ref !== "string" || typeof o.quote !== "string") return o;
    const { ref, quote, ...rest } = o;
    const [evidence] = book.resolve([{ ref, quote: quote as string }]);
    if (!evidence) dropped++;
    return { ...rest, evidence: evidence ?? null };
  };
  if (Array.isArray(value)) {
    const list = value.map(one);
    // A quotation with no source is worthless; an argument can stand without its supporting quote, and is shown as unsourced.
    return { content: list.filter((o) => !("significance" in o) || o.evidence), dropped };
  }
  return { content: one(value as Record<string, unknown>), dropped };
}

async function connectItem(db: DB, item: Item, chunks: Chunk[]) {
  const [items, entries, summary] = await Promise.all([
    loadItems(db), loadEntries(db),
    db.from("analyses").select("content").eq("item_id", item.id).eq("section", "summary").maybeSingle(),
  ]);
  const others = items.filter((i) => i.id !== item.id), notes = entries.filter((e) => e.item_id !== item.id);
  if (others.length + notes.length === 0) throw new AiError("There is nothing to connect this to yet. Add another work or a note first.");
  const book = new RefBook();
  const step = Math.max(1, Math.floor(chunks.length / 40));
  const sample = chunks.filter((_, i) => i % step === 0).slice(0, 40);
  const passages = sample.map((c) => `[${book.add("P", { type: "chunk", id: c.id, item_id: item.id, label: item.title, date: null, page: c.page, locator: c.locator, text: c.content })}] ${c.content}`).join("\n\n");
  const library = writeLibrary(book, others), written = writeEntries(book, notes, 300_000);
  const { data, runId, model } = await structured(db, {
    task: "connect_document", scope: { item_id: item.id, passages: sample.length, of: chunks.length },
    schema: z.object({ connections: z.array(z.object({ target: z.string().describe("Label of the source (S…) or entry (E…)"), relation: z.string().describe("Short verb phrase from this document to the target, such as 'disputes' or 'extends'"), explanation: z.string(), strength: Strength, evidence: Ev })) }),
    system: `${HOUSE_RULES}\n\nSuggest how one document relates to the rest of the reader's library and notes. These are suggestions for the reader to accept or reject. Prefer a few specific relationships to many general ones; sharing a broad subject is not a relationship.`,
    content: [{ type: "text", text: `<document title="${esc(item.title)}" author="${esc(item.authors.join(", "))}">\n${summary.data ? `Summary: ${JSON.stringify(summary.data.content)}\n\n` : ""}Sampled passages:\n${passages}\n</document>\n\n${library.xml}\n\n${written.xml}\n\nCite at least one passage from the document or one record on the other side for each connection.` }],
  });
  const content: object[] = [], edges: object[] = [];
  for (const c of data.connections) {
    const target = book.get(c.target);
    if (!target || target.type === "chunk" || target.id === item.id) continue;
    const evidence = book.resolve(c.evidence);
    if (evidence.length === 0) continue;
    content.push({ target: { type: target.type, id: target.id, label: target.label }, relation: c.relation, explanation: c.explanation, strength: c.strength, evidence });
    edges.push(aiEdge("item", item.id, target.type, target.id, c.relation, c.strength, c.explanation, evidence, runId));
  }
  await insertEdges(db, edges);
  must({ ...(await db.from("analyses").upsert({ item_id: item.id, section: "connections", content, model, run_id: runId, coverage: { chunks: sample.length, total: chunks.length, dropped: data.connections.length - content.length }, created_at: new Date().toISOString() }, { onConflict: "item_id,section" })), data: true });
}

// ───────────────────────── graph ─────────────────────────

const aiEdge = (st: string, sid: string, tt: string, tid: string, relation: string, strength: string, rationale: string, evidence: Evidence[], run_id: string) =>
  ({ source_type: st, source_id: sid, target_type: tt, target_id: tid, relation: relation.slice(0, 200), origin: "ai", status: "suggested", strength, rationale, evidence, run_id });

/** Existing rows win, so re-running never revives a suggestion you rejected or downgrades one you confirmed. */
async function insertEdges(db: DB, edges: object[]) {
  if (!edges.length) return 0;
  const rows = must(await db.from("edges").upsert(edges, { onConflict: "user_id,source_type,source_id,target_type,target_id,relation", ignoreDuplicates: true }).select("id")) as unknown[];
  return rows.length;
}

export async function discoverConnections(db: DB) {
  const { book, items, entries, xml, coverage } = await loadCorpus(db);
  needEntries(items.length + entries.length, 3, "sources or notes");
  const known = must(await db.from("nodes").select("id, label")) as { id: string; label: string }[];
  const { data, runId } = await structured(db, {
    task: "discover_connections", scope: coverage, effort: "high",
    schema: z.object({
      concepts: z.array(z.object({ label: z.string(), type: z.enum(["concept", "theory", "person", "event"]), description: z.string().describe("One neutral sentence") })),
      concept_links: z.array(z.object({ record: z.string().describe("Label of a source or entry"), concept: z.string().describe("A concept label, exactly as listed"), relation: z.string().describe("Verb phrase from the record to the concept, such as 'defends' or 'questions'"), rationale: z.string(), strength: Strength, evidence: Ev })),
      record_links: z.array(z.object({ from: z.string(), to: z.string(), relation: z.string(), rationale: z.string(), strength: Strength, evidence: Ev })),
      concept_to_concept: z.array(z.object({ from: z.string(), to: z.string(), relation: z.string(), rationale: z.string(), strength: Strength })),
    }),
    system: `${HOUSE_RULES}\n\nBuild suggestions for a knowledge graph. Identify political theories, philosophical concepts, historical events and important individuals that the records actually discuss, and link records to them. Then look for links between records that seem unrelated at first, across subjects and dates. Every link is shown to the reader as an unconfirmed inference, so state it modestly and give the reason. Use an existing concept label when one fits.`,
    content: [{ type: "text", text: `${xml}\n\nConcepts already in the graph: ${known.map((k) => k.label).join("; ") || "none"}\n\nReturn up to 25 concepts, 60 concept links, 25 record links and 15 links between concepts.` }],
  });

  const ids = new Map(known.map((k) => [k.label.trim().toLowerCase(), k.id]));
  const used = new Set([...data.concept_links.map((l) => l.concept), ...data.concept_to_concept.flatMap((l) => [l.from, l.to])].map((s) => s.trim().toLowerCase()));
  const fresh = data.concepts.filter((c) => c.label.trim() && used.has(c.label.trim().toLowerCase()) && !ids.has(c.label.trim().toLowerCase()));
  const unique = [...new Map(fresh.map((c) => [c.label.trim().toLowerCase(), c])).values()];
  if (unique.length) {
    const vecs = await embed(unique.map((c) => `${c.label}. ${c.description}`), "passage").catch(() => null);
    const rows = must(await db.from("nodes").insert(unique.map((c, i) => ({ type: c.type, label: c.label.trim().slice(0, 200), description: c.description, origin: "ai", embedding: vecs ? toVec(vecs[i]) : null }))).select("id, label")) as { id: string; label: string }[];
    rows.forEach((r) => ids.set(r.label.trim().toLowerCase(), r.id));
  }
  const node = (label: string) => ids.get(label.trim().toLowerCase());
  const edges: object[] = [];
  for (const l of data.concept_links) {
    const rec = book.get(l.record), id = node(l.concept), ev = book.resolve(l.evidence);
    if (rec && id && ev.length) edges.push(aiEdge(rec.type, rec.id, "node", id, l.relation, l.strength, l.rationale, ev, runId));
  }
  for (const l of data.record_links) {
    const a = book.get(l.from), b = book.get(l.to), ev = book.resolve(l.evidence);
    if (a && b && a.id !== b.id && ev.length) edges.push(aiEdge(a.type, a.id, b.type, b.id, l.relation, l.strength, l.rationale, ev, runId));
  }
  for (const l of data.concept_to_concept) {
    const a = node(l.from), b = node(l.to);
    // No record can prove a link between two ideas, so these never claim more than weak support.
    if (a && b && a !== b) edges.push(aiEdge("node", a, "node", b, l.relation, "weak", l.rationale, [], runId));
  }
  const dedup = [...new Map(edges.map((e) => { const x = e as Edge; return [`${x.source_id}|${x.target_id}|${x.relation}`, e]; })).values()];
  return { added: await insertEdges(db, dedup), concepts: unique.length, coverage };
}

/** Suggests where one entry could go next, and what else in the notebook it touches. */
export async function developIdea(db: DB, entryId: string) {
  const entry = must(await db.from("entries").select(ENTRY_COLS).eq("id", entryId).maybeSingle()) as unknown as EntryWithItem | null;
  if (!entry) throw new AiError("That entry no longer exists.");
  const book = new RefBook();
  const [entries, items] = await Promise.all([loadEntries(db), loadItems(db)]);
  const self = writeEntries(book, [entry]); // always E1
  const rest = writeEntries(book, entries.filter((e) => e.id !== entry.id), 400_000), library = writeLibrary(book, items);
  const { data, runId } = await structured(db, {
    task: "develop_idea", scope: { entry_id: entry.id, entries: rest.included },
    schema: z.object({
      reading: z.string().describe("What the idea commits you to, in two or three sentences"),
      directions: z.array(z.object({ direction: z.string(), first_step: z.string() })).describe("Two to four ways to take it further"),
      strongest_objection: z.string(),
      connections: z.array(z.object({ target: z.string(), relation: z.string(), explanation: z.string(), strength: Strength, evidence: Ev })),
    }),
    system: `${HOUSE_RULES}\n\nHelp the reader develop one idea from their commonplace book. Look for links to records that seem unrelated on the surface.`,
    content: [{ type: "text", text: `The idea to develop is E1.\n\n${self.xml}\n\n<rest_of_notebook>\n${library.xml}\n${rest.xml}\n</rest_of_notebook>` }],
  });
  const links = data.connections.flatMap((c) => {
    const t = book.get(c.target), ev = book.resolve(c.evidence);
    return t && t.id !== entry.id && ev.length ? [{ ...c, t, ev }] : [];
  });
  await insertEdges(db, links.map((l) => aiEdge("entry", entry.id, l.t.type, l.t.id, l.relation, l.strength, l.explanation, l.ev, runId)));
  must({ ...(await db.from("insights").delete().eq("kind", "development").eq("topic", entry.id).eq("status", "active")), data: true });
  must({ ...(await db.from("insights").insert({
    kind: "development", topic: entry.id, title: "Where this could go", body: data.reading, run_id: runId,
    payload: { directions: data.directions, objection: data.strongest_objection }, evidence: links.flatMap((l) => l.ev),
  })), data: true });
  return { connections: links.length };
}

// ───────────────────────── observatory ─────────────────────────

const OBSERVATORY = `${HOUSE_RULES}

You are helping the reader examine how they reason. This is analysis of written statements, not a psychological assessment, so describe what the text does and never what kind of person wrote it. Do not assign a political label such as "liberal" or "conservative". Judge positions only from entries in the reader's own words; a saved quotation or a book in the library shows what they read, not what they believe.

Say how strong the evidence is and why. One statement is weak evidence. Several statements across different dates that point the same way are moderate or strong.`;

export const LENSES = ["ideology", "bias", "contradiction", "blind_spot"] as const;
export type Lens = (typeof LENSES)[number];

export async function observe(db: DB, lens: Lens): Promise<{ found: number; discarded: number; coverage: Coverage }> {
  const corpus = await loadCorpus(db);
  const own = corpus.entries.filter((e) => OWN_VOICE.includes(e.kind)).length;
  needEntries(own, 3, "notes, opinions or reflections in your own words");
  const ask = async <S extends z.ZodType>(schema: S, instruction: string) =>
    structured(db, { task: `observatory_${lens}`, schema, effort: "high", system: OBSERVATORY, scope: { ...corpus.coverage }, content: [{ type: "text", text: `${corpus.xml}\n\n${instruction}` }] });

  const rows: Finding[] = [];
  let total = 0, runId = "";

  if (lens === "ideology") {
    const r = await ask(z.object({ dimensions: z.array(z.object({
      dimension: z.enum(Object.keys(DIMENSIONS) as [Dimension, ...Dimension[]]),
      observation: z.string().describe("What the statements show, including tension and nuance"),
      conditions: z.string().nullable().describe("Circumstances in which the reader's position shifts, if the entries show any"),
      first_pole: Ev, second_pole: Ev, strength: Strength, strength_reason: z.string(),
    })) }), `For each dimension the reader has actually written about, collect statements on either side.\n${Object.entries(DIMENSIONS).map(([k, [a, b]]) => `- ${k}: first pole ${a.toLowerCase()}, second pole ${b.toLowerCase()}`).join("\n")}\nLeave out a dimension with no explicit statements. A statement may support neither pole; then leave it out.`);
    runId = r.runId; total = r.data.dimensions.length;
    for (const d of r.data.dimensions) {
      const a = ownOnly(corpus.book.resolve(d.first_pole), corpus.entries), b = ownOnly(corpus.book.resolve(d.second_pole), corpus.entries);
      if (a.length + b.length === 0) continue;
      const [p, q] = DIMENSIONS[d.dimension];
      rows.push({ kind: "ideology", title: `${p} and ${q.toLowerCase()}`, body: d.observation, strength: cap(d.strength, a.length + b.length), evidence: [...a, ...b],
        payload: { dimension: d.dimension, first: a, second: b, conditions: d.conditions, strength_reason: d.strength_reason } });
    }
  } else if (lens === "bias") {
    const r = await ask(z.object({ patterns: z.array(z.object({
      bias: z.enum(Object.keys(BIASES) as [keyof typeof BIASES, ...(keyof typeof BIASES)[]]), title: z.string(), observation: z.string(),
      charitable_reading: z.string().describe("The best case that this is sound reasoning rather than bias"),
      check: z.string().describe("One concrete thing the reader could do to test it"),
      strength: Strength, strength_reason: z.string(), evidence: Ev,
    })) }), `Identify possible patterns of these kinds in the reader's own arguments and notes: ${Object.values(BIASES).join(", ")}. Each needs a specific example. The balance of the library can support a finding of selection bias.`);
    runId = r.runId; total = r.data.patterns.length;
    for (const p of r.data.patterns) {
      const evidence = corpus.book.resolve(p.evidence);
      if (evidence.length) rows.push({ kind: "bias", title: p.title, body: p.observation, strength: cap(p.strength, evidence.length), evidence, payload: { bias: p.bias, charitable: p.charitable_reading, check: p.check, strength_reason: p.strength_reason } });
    }
  } else if (lens === "contradiction") {
    const r = await ask(z.object({ pairs: z.array(z.object({
      title: z.string(), explanation: z.string(),
      classification: z.enum(["contradiction", "change_of_view", "context_dependent"]).describe("contradiction: both cannot be held at once. change_of_view: the later statement revises the earlier. context_dependent: they apply to different circumstances."),
      context: z.string().describe("What was different about the circumstances, dates or subject of each statement"),
      earlier: z.object({ ref: z.string(), quote: z.string() }), later: z.object({ ref: z.string(), quote: z.string() }),
      question: z.string().describe("A question that would help the reader settle it"), strength: Strength, strength_reason: z.string(),
    })) }), "Find pairs of the reader's own statements that seem to conflict. Classify each honestly: most apparent conflicts are changes of view or depend on context, and changing one's mind is not a fault.");
    runId = r.runId; total = r.data.pairs.length;
    for (const p of r.data.pairs) {
      const ev = ownOnly(corpus.book.resolve([p.earlier, p.later]), corpus.entries).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
      if (ev.length === 2) rows.push({ kind: "contradiction", title: p.title, body: p.explanation, strength: p.strength, evidence: ev, payload: { classification: p.classification, context: p.context, question: p.question, strength_reason: p.strength_reason } });
    }
  } else {
    const r = await ask(z.object({ blind_spots: z.array(z.object({
      title: z.string(), observation: z.string().describe("The perspective that is missing or under-represented"), why_suspected: z.string(),
      counterargument: z.string().describe("The strongest version of the case the reader has not met"),
      strength: Strength, strength_reason: z.string(), evidence: Ev, works: z.array(Work).describe("One to three real, published works that make this case"),
    })) }), "Identify perspectives the reader may be overlooking, by comparing what they argue and read with the wider debate. The evidence is what the reader wrote or collected that shows the gap. Recommend only works you are confident exist.");
    runId = r.runId; total = r.data.blind_spots.length;
    for (const s of r.data.blind_spots) {
      const evidence = corpus.book.resolve(s.evidence);
      if (!evidence.length) continue;
      const works = await Promise.all(s.works.map(async (w) => ({ ...w, verification: await verifyWork(w) })));
      rows.push({ kind: "blind_spot", title: s.title, body: s.observation, strength: cap(s.strength, evidence.length), evidence, payload: { why: s.why_suspected, counterargument: s.counterargument, strength_reason: s.strength_reason, works } });
    }
  }
  await saveInsights(db, runId, [lens], rows);
  return { found: rows.length, discarded: total - rows.length, coverage: corpus.coverage };
}

const ownOnly = (ev: Evidence[], entries: EntryWithItem[]) => {
  const own = new Set(entries.filter((e) => OWN_VOICE.includes(e.kind)).map((e) => e.id));
  return ev.filter((e) => e.type === "entry" && own.has(e.id));
};
/** The model's own rating cannot exceed what the count of checked quotations supports. */
export const cap = (s: "weak" | "moderate" | "strong", n: number) => (n <= 1 ? "weak" : n === 2 && s === "strong" ? "moderate" : s);

// ───────────────────────── evolution ─────────────────────────

export async function evolution(db: DB, topic: string) {
  const all = await loadEntries(db, POSITION_KINDS);
  const mine = all.filter((e) => e.topic?.trim().toLowerCase() === topic.trim().toLowerCase()).sort((a, b) => a.entry_date.localeCompare(b.entry_date));
  needEntries(mine.length, 2, `dated notes on "${topic}"`);
  const book = new RefBook();
  const items = await loadItems(db);
  const first = mine[0].entry_date, last = mine[mine.length - 1].entry_date;
  const readBetween = items.filter((i) => { const d = i.finished_on ?? i.started_on; return d && d >= first && d <= last; });
  const e = writeEntries(book, mine), l = writeLibrary(book, readBetween);
  const { data, runId } = await structured(db, {
    task: "evolution", scope: { topic, entries: e.included, of: mine.length }, effort: "high",
    schema: z.object({
      summary: z.string(),
      changes: z.array(z.object({ what: z.string(), from: z.object({ ref: z.string(), quote: z.string() }), to: z.object({ ref: z.string(), quote: z.string() }) })),
      constants: z.array(z.object({ argument: z.string(), evidence: Ev })),
      reconsidered: z.array(z.object({ assumption: z.string(), evidence: Ev })),
      possible_sources: z.array(z.object({ ref: z.string().describe("S label of a work read in this period"), overlap: z.string().describe("What the work and the later entry have in common") })),
    }),
    system: `${HOUSE_RULES}\n\nTrace how the reader's position on one topic developed. You are given their dated notes and the works they read in the same period. Reading something is not evidence that it changed their mind: list a work under possible_sources only as something that overlaps in time and theme, and never say or imply it caused a change.`,
    content: [{ type: "text", text: `Topic: ${topic}\n\n${e.xml}\n\nWorks read between ${first} and ${last}:\n${l.xml}` }],
  });
  const changes = data.changes.flatMap((c) => { const [a] = book.resolve([c.from]), [b] = book.resolve([c.to]); return a && b ? [{ what: c.what, from: a, to: b }] : []; });
  const constants = data.constants.map((c) => ({ argument: c.argument, evidence: book.resolve(c.evidence) })).filter((c) => c.evidence.length);
  const reconsidered = data.reconsidered.map((c) => ({ assumption: c.assumption, evidence: book.resolve(c.evidence) })).filter((c) => c.evidence.length);
  const possible = data.possible_sources.flatMap((s) => { const r = book.get(s.ref); return r?.type === "item" ? [{ item_id: r.id, title: r.label, overlap: s.overlap }] : []; });
  await saveInsights(db, runId, ["evolution"], [{
    kind: "evolution", topic: topic.trim().toLowerCase(), title: topic, body: data.summary, payload: { changes, constants, reconsidered, possible_sources: possible, first, last },
    evidence: [...changes.flatMap((c) => [c.from, c.to]), ...constants.flatMap((c) => c.evidence)],
  }], topic.trim().toLowerCase());
  return { changes: changes.length };
}

// ───────────────────────── weekly notes and profile ─────────────────────────

export async function weekly(db: DB) {
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
  const c = await loadCorpus(db);
  needEntries(c.entries.length, 3, "notes");
  const { data, runId } = await structured(db, {
    task: "weekly", scope: { since, ...c.coverage },
    schema: z.object({
      observations: z.array(z.object({ title: z.string(), observation: z.string(), evidence: Ev })),
      counterarguments: z.array(z.object({ position: z.string().describe("The reader's position, neutrally stated"), counterargument: z.string(), evidence: Ev })),
    }),
    system: `${HOUSE_RULES}\n\nWrite a short weekly note for the reader: what their recent reading and writing has been circling around, and what is worth returning to.`,
    content: [{ type: "text", text: `Today is ${new Date().toISOString().slice(0, 10)}. The past week began on ${since}.\n\n${c.xml}\n\nReturn two to four observations, giving most weight to the past week and saying so if it was quiet. Then return up to three serious counterarguments to positions the reader has stated in their own words.` }],
  });
  const rows: Finding[] = [];
  for (const o of data.observations) { const evidence = c.book.resolve(o.evidence); if (evidence.length) rows.push({ kind: "weekly", title: o.title, body: o.observation, evidence, payload: { since } }); }
  for (const o of data.counterarguments) { const evidence = ownOnly(c.book.resolve(o.evidence), c.entries); if (evidence.length) rows.push({ kind: "counterargument", title: o.position, body: o.counterargument, evidence }); }
  await saveInsights(db, runId, ["weekly", "counterargument"], rows);
  return { found: rows.length };
}

export async function profile(db: DB) {
  const c = await loadCorpus(db);
  needEntries(c.entries.length, 3, "notes");
  const { data, runId } = await structured(db, {
    task: "profile", scope: { ...c.coverage },
    schema: z.object({ findings: z.array(z.object({ aspect: z.enum(["recurring_theme", "recurring_question", "framework", "sustained_curiosity", "emerging_interest"]), title: z.string(), description: z.string(), strength: Strength, evidence: Ev })) }),
    system: `${HOUSE_RULES}\n\nDescribe the reader's intellectual interests from their notes and library. Reading often about a subject shows interest, not expertise, so never describe the reader as knowledgeable or expert.`,
    content: [{ type: "text", text: `${c.xml}\n\nIdentify recurring themes, questions the reader keeps returning to, theoretical frameworks they tend to reason with, areas of sustained curiosity and emerging interests. Up to three of each.` }],
  });
  const rows = data.findings.flatMap((f): Finding[] => { const evidence = c.book.resolve(f.evidence); return evidence.length ? [{ kind: "profile", title: f.title, body: f.description, strength: cap(f.strength, evidence.length), evidence, payload: { aspect: f.aspect } }] : []; });
  await saveInsights(db, runId, ["profile"], rows);
  return { found: rows.length, coverage: c.coverage };
}

// ───────────────────────── discovery ─────────────────────────

const REASONS = { history: "Builds on your reading", interest: "Follows a current interest", question: "Addresses an open question", perspective: "Adds a missing perspective", counterargument: "Challenges a position you hold", literature: "Related scholarship" } as const;

export async function recommend(db: DB) {
  const c = await loadCorpus(db);
  needEntries(c.items.length + c.entries.length, 3, "sources or notes");
  const past = must(await db.from("insights").select("title").eq("kind", "recommendation").neq("status", "active")) as { title: string }[];
  const { data, runId } = await structured(db, {
    task: "recommend", scope: { ...c.coverage },
    schema: z.object({ works: z.array(Work.extend({ reason: z.enum(Object.keys(REASONS) as [keyof typeof REASONS, ...(keyof typeof REASONS)[]]), evidence: Ev })) }),
    system: `${HOUSE_RULES}\n\nRecommend reading that widens the reader's view. Recommend only published works you are confident exist, with the author's real name. Include works from outside the traditions and regions already well represented in the library.`,
    content: [{ type: "text", text: `${c.xml}\n\nRecommend eight works that are not in the library. At least three must seriously challenge a position the reader has stated. For each, "why" says what it would add, and the evidence is the note, question or source that prompted it.\n\nAlready considered, do not repeat: ${past.map((p) => p.title).join("; ") || "none"}` }],
  });
  const have = new Set(c.items.map((i) => i.title.trim().toLowerCase()));
  const rows = (await Promise.all(data.works.filter((w) => !have.has(w.title.trim().toLowerCase())).map(async (w): Promise<Finding | null> => {
    const evidence = c.book.resolve(w.evidence);
    if (!evidence.length) return null;
    return { kind: "recommendation", title: w.title, body: w.why, evidence, payload: { author: w.author, year: w.year, type: w.kind, reason: REASONS[w.reason], verification: await verifyWork(w) } };
  }))).filter((r): r is Finding => r !== null);
  await saveInsights(db, runId, ["recommendation"], rows);
  return { found: rows.length };
}

export async function roadmap(db: DB, title: string, description: string) {
  const book = new RefBook();
  const [items, entries] = await Promise.all([loadItems(db), loadEntries(db)]);
  const l = writeLibrary(book, items), e = writeEntries(book, entries, 200_000);
  const { data, runId } = await structured(db, {
    task: "roadmap", scope: { items: l.included, entries: e.included }, effort: "high",
    schema: z.object({
      overview: z.string().describe("Two or three sentences on the shape of the pathway"),
      stages: z.array(z.object({ name: z.string(), steps: z.array(z.object({
        kind: z.enum(["book", "article", "paper", "report", "question"]), title: z.string().describe("Title of the work, or the question itself"),
        author: z.string().nullable(), year: z.string().nullable(), why: z.string(),
        library_ref: z.string().nullable().describe("S label if this is already in the reader's library"),
      })) })),
    }),
    system: `${HOUSE_RULES}\n\nDesign a structured reading pathway for a learning objective. Use the reader's own library where it fits, then add published works you are confident exist. Include scholars from the region under study where there is one, works that disagree with each other, and questions to answer along the way.`,
    content: [{ type: "text", text: `Objective: ${title}${description ? `\nWhat the reader says about it: ${description}` : ""}\n\n${l.xml}\n\n${e.xml}\n\nPlan three to five stages with two to five steps each, including at least one question per stage.` }],
  });
  const obj = must(await db.from("objectives").insert({ title, description: description || null, overview: data.overview, run_id: runId }).select("id").single()) as { id: string };
  const flat = data.stages.flatMap((s) => s.steps.map((x) => ({ ...x, stage: s.name })));
  const steps = await Promise.all(flat.map(async (s, position) => {
    const rec = s.library_ref ? book.get(s.library_ref) : undefined;
    const own = rec?.type === "item" ? rec : undefined;
    return {
      objective_id: obj.id, position, stage: s.stage, kind: s.kind, title: own?.label ?? s.title, author: s.author, year: s.year, why: s.why, origin: "ai", item_id: own?.id ?? null,
      verification: s.kind === "question" || own ? null : await verifyWork(s),
    };
  }));
  must({ ...(await db.from("objective_steps").insert(steps)), data: true });
  return { id: obj.id };
}

export { ANALYSIS_SECTIONS, ITEM_COLS };
