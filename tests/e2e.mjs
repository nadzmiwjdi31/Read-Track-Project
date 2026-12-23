/** Browser test of the main journeys. Needs a running app and Supabase: see "Tests" in the README. */
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import path from "node:path";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { ({ chromium } = createRequire(path.join(execSync("npm root -g").toString().trim(), "x.js"))("playwright")); }

const BASE = process.env.BASE_URL ?? "http://localhost:3100", FOLDER = process.env.TEST_FOLDER, SHOTS = process.env.SHOTS;
const email = `reader${Date.now()}@example.com`;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 940 } });
const page = await ctx.newPage();
page.setDefaultTimeout(12000);
const problems = [];
page.on("pageerror", (e) => problems.push(`page error at ${page.url()}: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) problems.push(`console at ${page.url()}: ${m.text().slice(0, 300)}`); });
let failed = 0;
const step = async (name, fn) => { const t = Date.now(); try { await fn(); console.log(`ok    ${name} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${String(e.message).split("\n").slice(0, 6).join("\n      ")}`); if (SHOTS) await page.screenshot({ path: `${SHOTS}/fail-${failed}.png` }); } };
const shot = async (n) => { if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/${n}.png` }); } };
// A script can act before React has attached its handlers; a person cannot. Wait until it has.
const ready = () => page.waitForFunction(() => { const m = document.querySelector("main"); return m && Object.keys(m).some((k) => k.startsWith("__react")); });
const go = async (p) => { await page.goto(BASE + p, { waitUntil: "load" }); await ready(); };
const see = (t, o = {}) => page.getByText(t, o).filter({ visible: true }).first().waitFor({ timeout: 12000 });
const assert = (c, m) => { if (!c) throw new Error(m); };

await step("signed-out visitors are sent to sign in", async () => { await go("/library"); assert(page.url().includes("/login"), page.url()); });
await step("API routes refuse signed-out callers", async () => { const r = await ctx.request.post(`${BASE}/api/ai/weekly`, { data: {} }); assert(r.status() === 401, r.status()); });
await step("create an account", async () => {
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("correct-horse"); await page.getByRole("button", { name: "Create account" }).click();
  await see("Your workspace is ready"); await shot("01-first-run");
});
await step("load demonstration data", async () => { await page.getByRole("button", { name: "Load demonstration data" }).click(); await page.getByText("Books read").waitFor({ timeout: 40000 }); });
await step("add a book by hand", async () => {
  await go("/library/new"); await page.getByLabel("Title", { exact: true }).fill("The Muqaddimah"); await page.locator("#authors").fill("Ibn Khaldun,"); await page.locator("#publication_date").fill("1377"); await page.locator("#subject").fill("History"); await page.locator("#tags").fill("political authority, group feeling"); await page.locator("#main_arguments").fill("Solidarity founds dynasties; luxury dissolves them.");
  await page.getByRole("button", { name: "Add to library" }).click(); await page.getByRole("heading", { level: 1, name: "The Muqaddimah" }).waitFor(); await see("1377");
});
await step("invalid input is explained", async () => { await go("/library/new"); await page.getByLabel("Title", { exact: true }).fill("x"); await page.locator("#publication_date").fill("last year"); await page.getByRole("button", { name: "Add to library" }).click(); await see(/Write the publication date as a year/); });
let doc;
if (FOLDER) {
  await step("import a folder: nested files, a duplicate, a scan and a damaged file", async () => {
    await go("/library/new?tab=files"); await page.waitForFunction(() => Object.keys(document.querySelector('[data-testid="folder"]') ?? {}).some((k) => k.startsWith("__react"))); await page.getByTestId("folder").setInputFiles(FOLDER); await see(/Import 5 files/); await page.getByRole("button", { name: /Import 5 files/ }).click();
    await page.getByRole("link", { name: "See your library" }).waitFor({ timeout: 90000 });
    await see("Already in your library"); await see(/scan with no text layer/); await see(/could not be opened/); await see(/unsupported/); await shot("02-import");
    doc = new URL(await page.getByRole("link", { name: "Notes on Local Government" }).first().getAttribute("href"), BASE).pathname;
  });
  await step("document details came from its title page", async () => { await go(doc); await see("Aminah Yusof"); await see("Civic Press"); await see("Malaysia"); await shot("03-document"); });
  await step("stored file opens through a signed link", async () => { const r = await ctx.request.get(`${BASE}/api/documents/${doc.split("/").pop()}/file`); assert(r.status() === 200 && (await r.body()).subarray(0, 4).toString() === "%PDF", r.status()); });
  await step("reading assistant saves checked, page-referenced results", async () => {
    await go(`${doc}?tab=analysis`); await page.getByLabel("Connections to your library").check(); await page.getByRole("button", { name: "Read and prepare" }).click();
    await see("Significant quotations", { exact: true }); await page.getByRole("heading", { name: "Significant quotations" }).waitFor({ timeout: 30000 });
    assert((await page.getByText("do not appear anywhere").count()) === 0, "an invented quotation was shown"); await see(/could not be found word for word/); await see("PDF p. 1"); await see("No matching passage was found"); await shot("04-analysis");
    await page.getByRole("button", { name: "Save to commonplace book" }).first().click(); await see("In your commonplace book");
  });
  await step("ask the document, with citations", async () => { await go(`${doc}?tab=chat`); await page.getByLabel("Your question").fill("What is the main argument?"); await page.keyboard.press("Enter"); await see("from your records"); await see("Beyond your records: the model"); await see(/and the document adds this/); await shot("05-chat"); await page.reload(); await see(/and the document adds this/); });
  await step("save a selected passage as a quotation", async () => { await go(`${doc}?tab=text`); await page.getByRole("button", { name: /Save selection/ }).nth(1).click(); await page.getByRole("button", { name: "Save entry" }).click(); await see("Saved to your commonplace book"); });
  await step("search by meaning finds a passage that shares few words", async () => { await go("/search?q=" + encodeURIComponent("faith groups teaching people how to vote")); const top = (await page.locator("ol > li").allInnerTexts()).slice(0, 2).join("\n"); assert(/Notes on Local Government/.test(top) && /mosque committees/.test(top), top.slice(0, 300)); await shot("06-search"); });
  await step("a question the library says nothing about returns nothing", async () => { await go("/search?q=" + encodeURIComponent("sourdough bread recipe")); await see(/Nothing in your records matches/); });
}
await step("search filters", async () => { await go("/search?q=justice&author=Plato&in=works"); const t = await page.locator("ol > li").allInnerTexts(); assert(t.length === 1 && /Republic/.test(t[0]), t.join("|").slice(0, 200)); });
await step("write, edit and delete an entry", async () => {
  await go("/commonplace/new?kind=opinion"); await page.getByLabel("Your words").fill("Elections alone do not make a democracy."); await page.locator("#e-topic").fill("Democracy"); await page.getByRole("button", { name: "Save entry" }).click(); await page.waitForURL(/commonplace\/[0-9a-f-]{36}/);
  await page.getByRole("link", { name: "Edit" }).click(); await page.locator("#e-title").fill("Beyond elections"); await page.getByRole("button", { name: "Save changes" }).click(); await page.getByRole("heading", { name: "Beyond elections" }).waitFor();
  await page.getByRole("button", { name: "Suggest where this could go" }).click(); await see("Ways to take it further"); await see("Inferred by AI, not confirmed"); await shot("07-entry");
  await page.getByRole("button", { name: "Delete" }).click(); await page.getByRole("button", { name: "Delete this entry" }).click(); await page.waitForURL(/commonplace$/); assert((await page.getByText("Beyond elections").count()) === 0, "entry still listed");
});
await step("daily reflection", async () => { await go("/commonplace?tab=daily"); await page.getByLabel("What did you learn?").fill("Capacity comes first."); await page.getByLabel("What remains unanswered?").fill("Who pays for it?"); await page.getByRole("button", { name: "Save entry" }).click(); await page.waitForURL(/commonplace\/[0-9a-f-]{36}/); await see("Who pays for it?"); });
await step("suggested connections stay inferred until confirmed", async () => {
  await go("/commonplace?tab=connections"); await page.getByRole("button", { name: "Look for connections" }).click(); await see(/new suggestions? to review/, {}); await see("Subsidiarity"); assert((await page.getByText("Unused idea").count()) === 0, "unlinked concept saved"); await shot("08-connections");
  const row = page.locator("li", { hasText: "Subsidiarity" }).first(); await row.getByRole("button", { name: "Confirm" }).click(); await page.waitForTimeout(1200); await go("/graph?focus=subsidiarity"); await see("Connected to 1"); await shot("09-graph-focus");
});
await step("graph overview and route finding", async () => { await go("/graph"); await see("Most connected ideas"); await page.waitForTimeout(3500); await shot("10-graph"); await go("/graph?focus=plato"); await page.locator("#route").selectOption({ label: "Friedrich A. Hayek" }); await see("then "); });
for (const [view, btn, want] of [["ideology", "Examine my statements", "Towards decentralisation"], ["bias", "Look for patterns", "The other reading"], ["contradiction", "Compare my statements", "Depends on context"], ["blind_spot", "Look for blind spots", "The case you have not met"]])
  await step(`observatory: ${view}`, async () => { await go(`/observatory?view=${view}`); await page.getByRole("button", { name: btn }).click(); await see(want); assert((await page.getByText(/Invented finding|do not appear anywhere/).count()) === 0, "unsupported finding shown"); await shot(`11-${view}`); });
await step("observatory: sources", async () => { await go("/observatory?view=sources"); await see("Where sources come from"); await shot("12-sources"); });
await step("opinion evolution, with influence only by confirmation", async () => { await go("/evolution?topic=Decentralisation"); await page.getByRole("button", { name: "Trace what changed" }).click(); await see("What stayed the same"); await see("Only you can say"); assert((await page.getByText("You confirmed this influence").count()) === 0, "influence assumed"); await page.getByRole("button", { name: "This influenced me" }).last().click(); await see("You confirmed this influence"); await shot("13-evolution"); });
await step("profile", async () => { await go("/profile"); await page.getByRole("button", { name: "Find themes and frameworks" }).click(); await see("Who decides"); await shot("14-profile"); });
await step("recommendations show whether the work was verified", async () => { await go("/discover"); await page.getByRole("button", { name: "Recommend reading" }).click(); await see("Weak Links"); await see(/Not checked against a catalogue|Not found on Open Library/); await shot("15-discover"); await page.getByRole("button", { name: "Want to read" }).click(); });
await step("learning objective", async () => { await go("/discover?tab=objectives"); await page.locator("#o-title").fill("Understand the state"); await page.getByRole("button", { name: "Plan a reading pathway" }).click(); await page.waitForURL(/objective=/); await see("What is a state for?"); await shot("16-objective"); });
await step("assistant answers and keeps the conversation", async () => { await go("/assistant"); await page.getByRole("button", { name: /accumulated thoughts on democracy/ }).click(); await see("from your records"); await page.waitForURL(/chat=/); await see("Earlier conversations"); await shot("17-assistant"); });
await step("weekly notes and dashboard", async () => { await go("/"); await page.getByRole("button", { name: /Write this week/ }).click(); await see("Circling institutions"); await shot("18-dashboard"); });
await step("customise the dashboard", async () => { await page.getByRole("button", { name: "Customise" }).click(); await page.getByRole("checkbox", { name: "Saved quotations" }).uncheck(); await page.getByRole("button", { name: "Save layout" }).click(); await page.getByRole("button", { name: "Customise" }).waitFor(); await go("/"); assert((await page.getByRole("heading", { name: "Saved quotations" }).count()) === 0, "widget still shown"); });
for (const v of ["", "?view=table", "?view=timeline", "?view=subjects", "?view=authors"]) await step(`library ${v || "covers"}`, async () => { await go(`/library${v}`); await see("The Republic"); await shot(`19-library-${v.split("=")[1] ?? "covers"}`); });
await step("export", async () => { const j = await (await ctx.request.get(`${BASE}/api/export?format=json`)).json(); assert(j.items.length > 12 && j.entries.length > 10 && j.edges.length > 5, "missing rows"); const z = await ctx.request.get(`${BASE}/api/export?format=markdown`); assert((await z.body()).subarray(0, 2).toString() === "PK", "not a zip"); });
if (process.env.PAUSE_BEFORE_CLEANUP) { console.log(email); await browser.close(); process.exit(0); }
await step("settings, and removing the demonstration leaves your own records", async () => { await go("/settings"); await see("Connected to Anthropic"); await shot("20-settings"); await page.getByRole("button", { name: "Remove demonstration data" }).click(); await page.getByRole("button", { name: "Load demonstration data" }).waitFor({ timeout: 20000 }); await go("/library"); await see("The Muqaddimah"); assert((await page.getByText("The Republic").count()) === 0, "demo data remains"); });
if (doc) {
  await step("another account cannot see any of it", async () => {
    const c2 = await browser.newContext(), p2 = await c2.newPage();
    await p2.goto(`${BASE}/login`); await p2.getByRole("button", { name: "Create an account" }).click(); await p2.getByLabel("Email").fill(`other${Date.now()}@example.com`); await p2.getByLabel("Password").fill("another-pass"); await p2.getByRole("button", { name: "Create account" }).click(); await p2.getByText("Your workspace is ready").waitFor();
    await p2.goto(BASE + doc); await p2.getByText("Nothing is stored at this address").waitFor(); assert(!(await p2.content()).includes("Notes on Local Government"), "title leaked");
    const f = await c2.request.get(`${BASE}/api/documents/${doc.split("/").pop()}/file`); assert(f.status() === 404, `file gave ${f.status()}`);
    const e = await (await c2.request.get(`${BASE}/api/export?format=json`)).json(); assert(e.items.length === 0 && e.entries.length === 0, "rows leaked"); await c2.close();
  });
  await step("delete a document", async () => { await go(doc); await page.getByRole("button", { name: "Delete" }).click(); await page.getByRole("button", { name: /Delete this entry and its file/ }).click(); await page.waitForURL(/library$/); await go(doc); await see("Nothing is stored at this address"); });
}
await step("small screens do not overflow", async () => { await page.setViewportSize({ width: 390, height: 844 }); for (const p of ["/", "/library", "/commonplace", "/graph", "/profile", "/observatory?view=sources", "/evolution", "/assistant", "/discover?tab=objectives", "/search?q=power", "/settings", "/library/new"]) { await go(p); const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert(w <= 0, `${p} overflows by ${w}px`); } await go("/"); await shot("21-mobile"); });

console.log(problems.length ? `\n${problems.length} browser problems:\n${[...new Set(problems)].join("\n")}` : "\nNo browser errors.");
console.log(failed ? `${failed} steps failed.` : "All steps passed.");
await browser.close();
process.exit(failed || problems.length ? 1 : 0);
