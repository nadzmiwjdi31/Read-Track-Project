import "server-only";
import { embed, entryText, itemText, toVec } from "./embed";
import { must, type DB } from "./supabase/server";

/**
 * Demonstration records. The works are real and the quotations come from public-domain texts;
 * the notes and opinions belong to an imaginary reader. Every row is saved with is_demo = true,
 * is labelled in the interface, and can be removed in one step. Nothing here imitates AI output.
 */
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const day = (days: number) => ago(days).slice(0, 10);

type W = { k: string; title: string; authors: string[]; publisher?: string; date: string; category: string; subject: string; tags: string[]; status: string; progress?: number; rating?: number; region: string; perspective: string; added: number; started?: number; finished?: number; args?: string; notes?: string };
const WORKS: W[] = [
  { k: "prince", title: "The Prince", authors: ["Niccolò Machiavelli"], date: "1532", category: "book", subject: "Politics and governance", tags: ["political authority", "statecraft"], status: "completed", rating: 5, region: "Italy", perspective: "Realism", added: 330, started: 328, finished: 315, args: "A ruler who wants to keep a state must learn when not to be good. Politics has its own logic, separate from private morality.", notes: "Read it as advice about founding order rather than as praise of cruelty." },
  { k: "republic", title: "The Republic", authors: ["Plato"], date: "-375", category: "book", subject: "Philosophy", tags: ["political authority", "justice"], status: "completed", rating: 4, region: "Greece", perspective: "Classical philosophy", added: 318, started: 312, finished: 280, args: "Justice in a city is each part doing its own work. Those who rule should be those who know." },
  { k: "liberty", title: "On Liberty", authors: ["John Stuart Mill"], date: "1859", category: "book", subject: "Philosophy", tags: ["individual liberty", "free speech"], status: "completed", rating: 5, region: "United Kingdom", perspective: "Liberalism", added: 270, started: 268, finished: 255, args: "Society may limit a person's freedom only to prevent harm to others." },
  { k: "serfdom", title: "The Road to Serfdom", authors: ["Friedrich A. Hayek"], publisher: "Routledge", date: "1944", category: "book", subject: "Economics", tags: ["individual liberty", "planning", "institutional power"], status: "completed", rating: 4, region: "United Kingdom", perspective: "Classical liberalism", added: 240, started: 236, finished: 214, args: "Central planning of an economy concentrates power in ways that threaten political freedom." },
  { k: "knowledge", title: "The Use of Knowledge in Society", authors: ["Friedrich A. Hayek"], publisher: "The American Economic Review", date: "1945-09", category: "journal", subject: "Economics", tags: ["decentralisation", "planning"], status: "completed", rating: 5, region: "United States", perspective: "Classical liberalism", added: 210, started: 210, finished: 208, args: "The knowledge an economy needs is dispersed. Prices coordinate it better than a central planner could." },
  { k: "federalist", title: "The Federalist Papers", authors: ["Alexander Hamilton", "James Madison", "John Jay"], date: "1788", category: "essay", subject: "Politics and governance", tags: ["federalism", "institutional power"], status: "reference", region: "United States", perspective: "Constitutionalism", added: 190 },
  { k: "state", title: "Seeing Like a State", authors: ["James C. Scott"], publisher: "Yale University Press", date: "1998", category: "book", subject: "Politics and governance", tags: ["decentralisation", "planning", "local knowledge"], status: "completed", rating: 5, region: "United States", perspective: "Anthropology", added: 165, started: 160, finished: 128, args: "Large schemes fail when the state simplifies what it governs and ignores practical, local knowledge." },
  { k: "imagined", title: "Imagined Communities", authors: ["Benedict Anderson"], publisher: "Verso", date: "1983", category: "book", subject: "History", tags: ["nationalism", "Southeast Asia"], status: "completed", rating: 4, region: "United Kingdom", perspective: "Marxist historiography", added: 120, started: 118, finished: 92, args: "The nation is an imagined political community, made thinkable by print capitalism." },
  { k: "mahathirism", title: "Paradoxes of Mahathirism: An Intellectual Biography of Mahathir Mohamad", authors: ["Khoo Boo Teik"], publisher: "Oxford University Press", date: "1995", category: "book", subject: "Politics and governance", tags: ["Malaysian politics", "nationalism", "Southeast Asia"], status: "reading", progress: 62, region: "Malaysia", perspective: "Political economy", added: 70, started: 60 },
  { k: "contract", title: "The Social Contract", authors: ["Jean-Jacques Rousseau"], date: "1762", category: "book", subject: "Philosophy", tags: ["political authority", "popular sovereignty"], status: "paused", progress: 35, region: "France", perspective: "Republicanism", added: 55, started: 50 },
  { k: "tocqueville", title: "Democracy in America", authors: ["Alexis de Tocqueville"], date: "1835", category: "book", subject: "Politics and governance", tags: ["democracy", "decentralisation"], status: "reading", progress: 18, region: "France", perspective: "Liberalism", added: 24, started: 20 },
  { k: "commons", title: "Governing the Commons", authors: ["Elinor Ostrom"], publisher: "Cambridge University Press", date: "1990", category: "book", subject: "Economics", tags: ["local knowledge", "collective action"], status: "want", region: "United States", perspective: "Institutional economics", added: 12 },
];

type E = { k: string; kind: string; title?: string; body: string; open?: string; topic?: string; tags?: string[]; src?: string; page?: string; at: number };
const ENTRIES: E[] = [
  { k: "q1", kind: "quotation", src: "prince", page: "Chapter 17", at: 316, topic: "Political authority", body: "Upon this a question arises: whether it be better to be loved than feared or feared than loved? It may be answered that one should wish to be both, but, because it is difficult to unite them in one person, it is much safer to be feared than loved, when, of the two, either must be dispensed with." },
  { k: "q2", kind: "quotation", src: "republic", page: "Book V", at: 290, topic: "Political authority", body: "Until philosophers are kings, or the kings and princes of this world have the spirit and power of philosophy, and political greatness and wisdom meet in one, cities will never have rest from their evils." },
  { k: "q3", kind: "quotation", src: "liberty", page: "Chapter 2", at: 260, topic: "Free speech", tags: ["individual liberty"], body: "If all mankind minus one, were of one opinion, and only one person were of the contrary opinion, mankind would be no more justified in silencing that one person, than he, if he had the power, would be justified in silencing mankind." },
  { k: "q4", kind: "quotation", src: "federalist", page: "No. 51", at: 188, topic: "Institutional power", body: "If men were angels, no government would be necessary. If angels were to govern men, neither external nor internal controls on government would be necessary." },
  { k: "q5", kind: "quotation", src: "contract", page: "Book I, chapter 1", at: 48, topic: "Popular sovereignty", body: "Man is born free; and everywhere he is in chains." },
  { k: "d1", kind: "opinion", title: "Power should sit close to the people it affects", topic: "Decentralisation", at: 330, body: "Decisions should be made locally wherever possible. Local governments know their own people, and central ministries mostly get in the way. I would move almost everything downwards." },
  { k: "d2", kind: "reflection", title: "Who actually has the staff?", topic: "Decentralisation", src: "knowledge", at: 205, tags: ["institutional capacity"], body: "Dispersed knowledge is a strong argument for local decisions, but knowing a problem is not the same as being able to fix it. Some councils have no engineers and no lawyers. Institutional capacity has to be part of the case." },
  { k: "d3", kind: "argument", title: "A role for federal oversight", topic: "Decentralisation", src: "state", at: 126, tags: ["federalism"], body: "Scott shows what goes wrong when the centre ignores local knowledge. But local elites can capture local government just as easily. Federal audit and a right of appeal look necessary, even if spending decisions stay local." },
  { k: "d4", kind: "opinion", title: "Decentralise on conditions", topic: "Decentralisation", at: 32, tags: ["institutional capacity"], body: "I still think local decisions are better by default, because local people hold knowledge the centre lacks. But powers should move only when the local body has the staff, the audit and the elections to use them well. Decentralisation is a sequence, not a switch." },
  { k: "s1", kind: "opinion", title: "Emergency powers", topic: "Liberty and security", at: 250, tags: ["individual liberty"], body: "No government should be able to detain anyone without trial, whatever the threat. Once the exception exists it will be used on critics." },
  { k: "s2", kind: "reflection", title: "Order first?", topic: "Liberty and security", src: "prince", at: 88, body: "Reading about newly independent states, I find myself accepting that a weak state facing an armed insurgency may need powers I would never give a settled one. Order seems to come before liberty in time, if not in value." },
  { k: "s3", kind: "argument", title: "Markets and planning", topic: "State and market", src: "serfdom", at: 212, tags: ["planning"], body: "Hayek is right that planning concentrates power. He says less about private concentrations of power, which can be just as hard to escape for a worker in a one-company town." },
  { k: "s4", kind: "opinion", title: "Industrial policy worked here", topic: "State and market", at: 58, tags: ["Malaysian politics", "planning"], body: "The electronics industry in Penang would not have grown without deliberate state support. Free markets did not build it on their own, and countries that say otherwise forget their own history." },
  { k: "u1", kind: "question", title: "When does a nation become imaginable?", topic: "Nationalism", src: "imagined", at: 95, tags: ["Southeast Asia"], body: "Anderson ties nationalism to print capitalism. How well does that travel to societies where oral and religious networks mattered more than newspapers?" },
  { k: "u2", kind: "question", title: "Does democracy need a prior sense of nationhood?", topic: "Democracy", src: "tocqueville", at: 15, tags: ["nationalism"], body: "Tocqueville begins with townships, not with the nation. Can democratic habits be learned locally before people agree on who the nation is?" },
  { k: "u3", kind: "unfinished", title: "Ports and parliaments", topic: "Southeast Asia", at: 40, body: "Trading ports in the archipelago had their own councils and customary law long before colonial legislatures. Is there a history of self-government here that the usual account skips?" },
  { k: "u4", kind: "research_idea", title: "Comparing capacity across state governments", topic: "Decentralisation", at: 28, tags: ["Malaysian politics", "institutional capacity"], body: "Compare how well different Malaysian states spend their development allocations, and whether staffing explains the difference better than party control." },
  { k: "r1", kind: "daily", title: "Townships as schools", topic: "Democracy", src: "tocqueville", at: 9, tags: ["decentralisation"], body: "Tocqueville treats local government as a place where people learn to be free, not just a way to deliver services. That is a different argument for decentralisation from the one about knowledge.", open: "What happens to that argument when turnout in local elections is low, or when there are no local elections at all?" },
  { k: "r2", kind: "daily", title: "Mahathir as a reader of the West", topic: "Malaysian politics", src: "mahathirism", at: 3, tags: ["nationalism"], body: "Khoo treats Mahathir's ideas as a system with tensions in it rather than as a list of slogans. The nationalism and the capitalism pull against each other.", open: "Which of those tensions were resolved in office and which were only postponed?" },
];

const NODES = [
  { k: "authority", type: "concept", label: "Political authority", description: "The right to rule and to be obeyed, as distinct from the power to compel." },
  { k: "federalism", type: "theory", label: "Federalism", description: "Division of powers between a central government and constituent units." },
  { k: "realism", type: "theory", label: "Political realism", description: "The view that politics follows interest and power rather than moral ideals." },
  { k: "liberalism", type: "theory", label: "Liberalism", description: "A family of theories that give priority to individual freedom and limited government." },
  { k: "merdeka", type: "event", label: "Malayan independence, 1957", description: "The end of British rule in the Federation of Malaya on 31 August 1957." },
];
const EDGES: [string, string, string][] = [
  ["i:prince", "n:realism", "is a founding text of"], ["i:prince", "n:authority", "analyses"], ["i:republic", "n:authority", "offers a theory of"],
  ["i:liberty", "n:liberalism", "defends"], ["i:serfdom", "n:liberalism", "defends"], ["i:serfdom", "n:authority", "warns against concentrating"], ["i:federalist", "n:federalism", "argues for"],
  ["i:mahathirism", "n:merdeka", "discusses the aftermath of"], ["i:prince", "i:republic", "takes the opposite approach to"], ["e:s3", "i:commons", "should be tested against"], ["e:d3", "n:federalism", "moves towards"],
];

export async function insertDemo(db: DB) {
  const { count } = await db.from("items").select("id", { count: "exact", head: true }).eq("is_demo", true);
  if (count) throw new Error("The demonstration library is already loaded.");

  const itemRows = WORKS.map((w) => ({
    title: w.title, authors: w.authors, publisher: w.publisher ?? null, publication_date: w.date, publication_year: parseInt(w.date, 10), category: w.category, subject: w.subject, tags: w.tags, status: w.status,
    progress: w.status === "completed" ? 100 : (w.progress ?? 0), rating: w.rating ?? null, source_region: w.region, perspective: w.perspective, main_arguments: w.args ?? null, notes: w.notes ?? null,
    started_on: w.started ? day(w.started) : null, finished_on: w.finished ? day(w.finished) : null, created_at: ago(w.added), is_demo: true,
  }));
  // Vectors are optional here: without them the demonstration still works through keyword search.
  const vec = async (texts: string[]) => (await embed(texts, "passage").catch(() => null))?.map(toVec) ?? texts.map(() => null);
  try {
    const iv = await vec(itemRows.map(itemText));
    const items = must(await db.from("items").insert(itemRows.map((r, n) => ({ ...r, embedding: iv[n] }))).select("id, title")) as { id: string; title: string }[];
    const itemId = new Map(WORKS.map((w) => [w.k, items.find((i) => i.title === w.title)!.id]));

    const entryRows = ENTRIES.map((e) => ({ kind: e.kind, title: e.title ?? null, body: e.body, open_questions: e.open ?? null, topic: e.topic ?? null, tags: e.tags ?? [], item_id: e.src ? itemId.get(e.src)! : null, page_ref: e.page ?? null, entry_date: day(e.at), created_at: ago(e.at), is_demo: true }));
    const ev = await vec(entryRows.map(entryText));
    const entries = must(await db.from("entries").insert(entryRows.map((r, n) => ({ ...r, embedding: ev[n] }))).select("id, body")) as { id: string; body: string }[];
    const entryId = new Map(ENTRIES.map((e) => [e.k, entries.find((x) => x.body === e.body)!.id]));

    const labels = NODES.map((n) => n.label.toLowerCase());
    const existing = must(await db.from("nodes").select("id, label_key").in("label_key", labels)) as { id: string; label_key: string }[];
    const missing = NODES.filter((n) => !existing.some((x) => x.label_key === n.label.toLowerCase()));
    const nv = await vec(missing.map((n) => `${n.label}. ${n.description}`));
    const made = missing.length ? (must(await db.from("nodes").insert(missing.map((n, i) => ({ type: n.type, label: n.label, description: n.description, origin: "user", is_demo: true, embedding: nv[i] }))).select("id, label_key")) as { id: string; label_key: string }[]) : [];
    const nodeId = new Map(NODES.map((n) => [n.k, [...existing, ...made].find((x) => x.label_key === n.label.toLowerCase())!.id]));

    const end = (s: string) => { const [t, k] = s.split(":"); return t === "i" ? { type: "item", id: itemId.get(k)! } : t === "e" ? { type: "entry", id: entryId.get(k)! } : { type: "node", id: nodeId.get(k)! }; };
    must(await db.from("edges").insert(EDGES.map(([a, b, relation]) => { const s = end(a), t = end(b); return { source_type: s.type, source_id: s.id, target_type: t.type, target_id: t.id, relation, origin: "user", status: "confirmed", is_demo: true }; })).select("id"));

    const obj = must(await db.from("objectives").insert({ title: "Understand the political economy of Southeast Asia", description: "Start from ideas about the state and the nation, then look at how they worked out in Malaysia.", is_demo: true }).select("id").single()) as { id: string };
    must(await db.from("objective_steps").insert([
      { stage: "Nation and state", kind: "book", title: "Imagined Communities", author: "Benedict Anderson", year: "1983", item_id: itemId.get("imagined"), done: true, why: "How nations came to be imagined, with much of its evidence from the region." },
      { stage: "Nation and state", kind: "question", title: "What did colonial states build that independent states kept?", why: "Links the history to present institutions." },
      { stage: "Malaysia", kind: "book", title: "Paradoxes of Mahathirism", author: "Khoo Boo Teik", year: "1995", item_id: itemId.get("mahathirism"), why: "Connects one leader's ideas to the economic policy of the period." },
      { stage: "Malaysia", kind: "question", title: "Who gained from state-led growth, and who did not?", why: "Keeps distribution in view." },
    ].map((s, position) => ({ ...s, position, objective_id: obj.id, origin: "user" })), { defaultToNull: false }).select("id"));
  } catch (e) {
    await deleteDemo(db);
    throw e;
  }
}

export async function deleteDemo(db: DB) {
  for (const t of ["objectives", "edges", "entries", "items", "nodes"]) {
    const { error } = await db.from(t).delete().eq("is_demo", true);
    if (error) throw new Error(error.message);
  }
}
