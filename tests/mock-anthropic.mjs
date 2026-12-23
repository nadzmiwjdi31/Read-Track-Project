/**
 * A stand-in for the Anthropic API, for automated tests only. The app never uses it unless
 * ANTHROPIC_BASE_URL is pointed here. It answers in the real wire format, quotes real words from
 * the request, and adds one invented quotation to each answer so tests can prove it is discarded.
 */
import http from "node:http";

const FAKE = "These words do not appear anywhere in the supplied records.";
export const requests = [];

function parse(text) {
  const passages = [...text.matchAll(/\[(P\d+)[^\]]*\]\s*([^\n]+)/g)].map((m) => ({ ref: m[1], quote: m[2].slice(0, 90) }));
  const entries = [...text.matchAll(/<entry ref="(E\d+)" kind="([^"]*)" voice="([^"]*)" date="([^"]*)"[^>]*>\n([\s\S]*?)\n<\/entry>/g)].map((m) => ({ ref: m[1], own: m[3].startsWith("the reader"), date: m[4], quote: m[5].split("\n").pop().split(". ")[0] }));
  const sources = [...text.matchAll(/<source ref="(S\d+)"[^>]*>\n([^\n]+)/g)].map((m) => ({ ref: m[1], quote: m[2].split(", by ")[0] }));
  return { passages, entries, sources, own: entries.filter((e) => e.own) };
}
const q = ({ ref, quote }) => ({ ref, quote });

function answer(schema, text) {
  const has = (k) => k in (schema.properties ?? {});
  const { passages: P, entries: E, sources: S, own: O } = parse(text);
  const fake = (r) => ({ ref: r?.ref ?? "E1", quote: FAKE });
  if (has("source_region")) return !/Local Government/.test(text) ? { title: null, authors: [], publisher: null, publication_date: null, category: "essay", subject: null, source_region: null } : { title: "Notes on Local Government", authors: ["Aminah Yusof"], publisher: "Civic Press", publication_date: "2019", category: "book", subject: "Politics and governance", source_region: "Malaysia" };
  if (has("connections") && !has("reading")) return { connections: [{ target: S[0]?.ref ?? E[0].ref, relation: "takes up a question from", explanation: "Both ask who should decide.", strength: "moderate", evidence: [q(P[0]), fake(P[0])] }, { target: S[1]?.ref ?? "S1", relation: "disputes", explanation: "No real evidence.", strength: "strong", evidence: [fake(P[0])] }] };
  if (has("summary") && has("arguments") || has("overview") === false && has("quotations")) {
    const all = { summary: { overview: "First paragraph.\n\nSecond paragraph.", central_claim: "Local bodies need capacity before powers.", audience: "Officials" }, arguments: [{ claim: "Capacity comes first", reasoning: "Because staff matter.", evidence_quality: "One case only.", ...q(P[0]) }, { claim: "Unsupported point", reasoning: "None.", evidence_quality: "None.", ...fake(P[0]) }], concepts: [{ term: "Capacity", explanation: "Ability to act.", use: "Central to the text.", ...q(P[0]) }], quotations: [{ significance: "States the thesis.", ...q(P[1] ?? P[0]) }, { significance: "Invented.", ...fake(P[0]) }], assumptions: [{ assumption: "Officials act in good faith", why_it_matters: "The plan relies on it.", stated: false, ...q(P[0]) }], methodology: { approach: "Argument from cases.", sources_used: "Council records.", limitations: [{ limitation: "Few cases", acknowledged: true }], ...q(P[0]) }, questions: [{ question: "Who should pay?", purpose: "Opens the funding debate." }] };
    return Object.fromEntries(Object.keys(schema.properties).map((k) => [k, all[k]]));
  }
  if (has("concept_links")) return { concepts: [{ label: "Subsidiarity", type: "concept", description: "Decisions belong at the lowest capable level." }, { label: "Unused idea", type: "concept", description: "Never linked." }], concept_links: [{ record: O[0].ref, concept: "Subsidiarity", relation: "argues for", rationale: "It favours local decisions.", strength: "moderate", evidence: [q(O[0])] }, { record: O[1].ref, concept: "Subsidiarity", relation: "invented", rationale: "x", strength: "strong", evidence: [fake(O[1])] }], record_links: [{ from: O[0].ref, to: S[0].ref, relation: "may respond to", rationale: "Shared concern.", strength: "weak", evidence: [q(O[0])] }], concept_to_concept: [] };
  if (has("directions")) return { reading: "It commits you to conditions.", directions: [{ direction: "Compare states", first_step: "List budgets." }], strongest_objection: "Conditions can be used to delay.", connections: [{ target: O[1].ref, relation: "revises", explanation: "Same subject.", strength: "moderate", evidence: [q(O[1])] }] };
  if (has("dimensions")) return { dimensions: [{ dimension: "central_decentral", observation: "Statements favour local decisions, with conditions.", conditions: "When local bodies lack staff.", first_pole: [q(O[1])], second_pole: [q(O[0]), fake(O[0]), q(E.find((e) => !e.own) ?? O[0])], strength: "strong", strength_reason: "Several dated statements." }] };
  if (has("patterns")) return { patterns: [{ bias: "overgeneralisation", title: "From one case to a rule", observation: "One case carries a general claim.", charitable_reading: "It may be shorthand.", check: "Find a counterexample.", strength: "strong", strength_reason: "Single example.", evidence: [q(O[0])] }, { bias: "anchoring", title: "Invented finding", observation: "x", charitable_reading: "x", check: "x", strength: "strong", strength_reason: "x", evidence: [fake(O[0])] }] };
  if (has("pairs")) return { pairs: [{ title: "Trial and emergency", explanation: "One rules out what the other allows.", classification: "context_dependent", context: "Settled and new states differ.", earlier: q(O[0]), later: q(O[1]), question: "What would count as settled?", strength: "moderate", strength_reason: "Two clear statements." }] };
  if (has("blind_spots")) return { blind_spots: [{ title: "Fiscal federalism", observation: "Little on revenue.", why_suspected: "Powers are discussed without money.", counterargument: "Powers without revenue are hollow.", strength: "moderate", strength_reason: "Pattern across notes.", evidence: [q(O[0])], works: [{ kind: "book", title: "Fiscal Federalism", author: "Wallace E. Oates", year: "1972", why: "The standard treatment." }] }] };
  if (has("possible_sources")) return { summary: "The position gained conditions.", changes: [{ what: "A default became conditional.", from: q(E[0]), to: q(E.at(-1)) }, { what: "Invented.", from: fake(E[0]), to: q(E.at(-1)) }], constants: [{ argument: "Local knowledge matters.", evidence: [q(E[0])] }], reconsidered: [{ assumption: "Councils are able.", evidence: [q(E[1] ?? E[0])] }], possible_sources: S.length ? [{ ref: S[0].ref, overlap: "Also concerns dispersed knowledge." }] : [] };
  if (has("observations")) return { observations: [{ title: "Circling institutions", observation: "Your notes return to capacity.", evidence: [q(E[0])] }], counterarguments: [{ position: "Local decisions are better", counterargument: "Coordination may matter more.", evidence: [q(O[0])] }] };
  if (has("findings")) return { findings: [{ aspect: "recurring_theme", title: "Who decides", description: "You return to this.", strength: "strong", evidence: [q(O[0]), q(O[1])] }] };
  if (has("works")) return { works: [{ kind: "book", title: "Weak Links", author: "Unknown Person", year: null, why: "Challenges you.", reason: "counterargument", evidence: [q(O[0])] }] };
  if (has("stages")) return { overview: "From ideas to cases.", stages: [{ name: "Foundations", steps: [{ kind: "book", title: S[0].quote, author: null, year: null, why: "You own it.", library_ref: S[0].ref }, { kind: "question", title: "What is a state for?", author: null, year: null, why: "Frames the rest.", library_ref: null }] }] };
  throw new Error(`mock has no answer for ${Object.keys(schema.properties ?? {})}`);
}

const PROMPT = (b) => b.messages.flatMap((m) => (typeof m.content === "string" ? [m.content] : m.content.filter((c) => c.type === "text").map((c) => c.text))).join("\n");

function blocks(b) {
  if (b.output_config?.format) return { stop: "end_turn", content: [{ type: "text", text: JSON.stringify(answer(b.output_config.format.schema, PROMPT(b))) }] };
  const last = b.messages.at(-1);
  const results = Array.isArray(last.content) ? last.content.filter((c) => c.type === "tool_result") : [];
  if (!results.length) return { stop: "tool_use", content: [{ type: "tool_use", id: "toolu_1", name: "search_notebook", input: { query: String(PROMPT({ messages: [last] })).split("\n").pop().slice(0, 200), only: "everything", author: null, limit: 8 } }] };
  const hits = results.flatMap((r) => (Array.isArray(r.content) ? r.content : [])).filter((c) => c.type === "search_result");
  const doc = b.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).find((c) => c.type === "document");
  const out = [{ type: "text", text: "Your records say this" }];
  if (hits[0]) out[0].citations = [{ type: "search_result_location", cited_text: hits[0].content[0].text.slice(0, 80), source: hits[0].source, title: hits[0].title, search_result_index: 0, start_block_index: 0, end_block_index: 1 }];
  if (doc) out.push({ type: "text", text: ", and the document adds this", citations: [{ type: "content_block_location", cited_text: doc.source.content[0].text.slice(0, 80), document_index: 0, document_title: doc.title, start_block_index: 0, end_block_index: 1, file_id: null }] });
  out.push({ type: "text", text: ".\n\n## Beyond your records\n\nGeneral background the library does not contain." });
  return { stop: "end_turn", content: out };
}

export const server = http.createServer(async (req, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  const b = JSON.parse(raw || "{}");
  requests.push(b);
  const fail = (status, message) => { console.error("MOCK REJECTED:", message); res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message } })); };
  if (req.headers["x-api-key"] === "bad" || req.headers.authorization === "Bearer bad") return res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }));
  // Rules of the real API that are easy to break by accident.
  if (b.temperature !== undefined || b.tool_choice?.type === "any" || b.thinking?.type === "disabled") return fail(400, "parameter not supported for this model");
  const strict = (s, at) => { if (s?.type === "object" && s.additionalProperties !== false) return at; for (const [k, v] of Object.entries(s?.properties ?? {})) { const r = strict(v, `${at}.${k}`); if (r) return r; } return s?.items ? strict(s.items, `${at}[]`) : null; };
  const loose = b.output_config?.format && strict(b.output_config.format.schema, "$");
  if (loose) return fail(400, `additionalProperties must be false at ${loose}`);
  let out;
  try { out = blocks(b); } catch (e) { return fail(400, e.message); }
  const send = (o) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
  res.writeHead(200, { "content-type": "text/event-stream" });
  send({ type: "message_start", message: { id: "msg_mock", type: "message", role: "assistant", model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: Math.ceil(raw.length / 4), output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } });
  out.content.forEach((c, index) => {
    if (c.type === "tool_use") { send({ type: "content_block_start", index, content_block: { ...c, input: {} } }); send({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(c.input) } }); }
    else { send({ type: "content_block_start", index, content_block: { type: "text", text: "", citations: c.citations ? [] : null } }); for (const x of c.citations ?? []) send({ type: "content_block_delta", index, delta: { type: "citations_delta", citation: x } }); for (let i = 0; i < c.text.length; i += 40) send({ type: "content_block_delta", index, delta: { type: "text_delta", text: c.text.slice(i, i + 40) } }); }
    send({ type: "content_block_stop", index });
  });
  send({ type: "message_delta", delta: { stop_reason: out.stop, stop_sequence: null }, usage: { output_tokens: 50 } });
  send({ type: "message_stop" });
  res.end();
});
if (process.argv[1]?.endsWith("mock-anthropic.mjs")) server.listen(Number(process.env.PORT ?? 4010), () => console.log("mock Anthropic API on", process.env.PORT ?? 4010));
