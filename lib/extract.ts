import JSZip from "jszip";
import { parseHTML } from "linkedom";

export type Meta = {
  title?: string; authors?: string[]; publisher?: string; publication_date?: string; isbn?: string; doi?: string; description?: string; image?: string;
};
export type Section = { page: number | null; locator: string | null; text: string };
export type Extracted = { sections: Section[]; pages: number | null; meta: Meta; cover: { data: Uint8Array; mime: string } | null };

export const SUPPORTED_EXT = ["pdf", "epub", "docx", "txt", "md", "markdown", "html", "htm"];
export const extOf = (name: string) => name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";

export async function extractDocument(data: Uint8Array, fileName: string): Promise<Extracted> {
  const ext = extOf(fileName);
  const isPdf = data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46;
  if (isPdf || ext === "pdf") return extractPdf(data);
  if (ext === "epub") return extractEpub(data);
  if (ext === "docx") return extractDocx(data);
  if (ext === "html" || ext === "htm") return extractHtml(new TextDecoder().decode(data), "https://localhost/");
  if (["txt", "md", "markdown"].includes(ext)) return { ...blank, sections: [{ page: null, locator: null, text: new TextDecoder().decode(data) }] };
  throw new Error(`.${ext || "unknown"} files are not supported. Use PDF, EPUB, DOCX, TXT, Markdown or HTML.`);
}
const blank: Extracted = { sections: [], pages: null, meta: {}, cover: null };

// ───────────── PDF ─────────────

async function extractPdf(data: Uint8Array): Promise<Extracted> {
  const { getDocumentProxy, extractText, getMeta, renderPageAsImage } = await import("unpdf");
  // pdf.js takes ownership of the buffer it is given, so each call gets its own copy.
  let pdf;
  try {
    pdf = await getDocumentProxy(data.slice());
  } catch (e) {
    if (/password/i.test((e as Error).message)) throw new Error("This PDF is password-protected. Save an unlocked copy and upload that.");
    throw new Error("This PDF could not be opened. The file may be damaged.");
  }
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const { info } = await getMeta(pdf).catch(() => ({ info: {} as Record<string, unknown> }));
  let cover: Extracted["cover"] = null;
  try {
    const png = await renderPageAsImage(data.slice(), 1, { canvasImport: () => import("@napi-rs/canvas"), width: 480 });
    cover = { data: new Uint8Array(png), mime: "image/png" };
  } catch {
    // A cover is a nicety; the library falls back to a typographic one.
  }
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const title = str(info?.Title);
  const head = text.slice(0, 6).join("\n");
  return {
    sections: text.map((t, i) => ({ page: i + 1, locator: null, text: t })),
    pages: totalPages,
    meta: {
      title: title && !junkTitle(title) ? title : undefined,
      authors: splitAuthors(str(info?.Author)),
      doi: head.match(/\b10\.\d{4,9}\/[-._;()/:a-z0-9]+/i)?.[0].replace(/[.,;)]+$/, ""),
      isbn: findIsbn(head),
    },
    cover,
  };
}

/** Exporters often leave a file name or template text where the title should be. */
export const junkTitle = (t: string) =>
  /^(untitled|microsoft word|title|document\d*|layout \d|slide \d|print)/i.test(t) || /\.(docx?|pdf|indd|tex|qxd|rtf|dvi|pmd)$/i.test(t) || !/[a-z\u00c0-\uffff]{3}/i.test(t);

export function splitAuthors(s: string | undefined): string[] | undefined {
  if (!s || /^(user|admin|owner|unknown|author|administrator|pc|windows user)$/i.test(s.trim())) return undefined;
  const list = s.split(/\s*(?:;|&|\band\b|\bdan\b|\n)\s*/i).flatMap((p) => {
    // "Hayek, Friedrich A." is one inverted name; "A Smith, B Jones" is two people.
    const parts = p.split(/\s*,\s*/).filter(Boolean);
    if (parts.length === 2 && !/\s/.test(parts[0])) return [`${parts[1]} ${parts[0]}`];
    return parts;
  }).map((p) => p.trim()).filter((p) => p.length > 1);
  return list.length ? list : undefined;
}

export function findIsbn(text: string): string | undefined {
  for (const m of text.matchAll(/ISBN(?:-1[03])?[:\s]*([\d][\d\s-]{8,16}[\dXx])/gi)) {
    const n = m[1].replace(/[\s-]/g, "").toUpperCase();
    if (n.length === 13 && [...n].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0) % 10 === 0) return n;
    if (n.length === 10 && [...n].reduce((s, d, i) => s + (d === "X" ? 10 : Number(d)) * (10 - i), 0) % 11 === 0) return n;
  }
}

/** Reads "Author - Title (Year).pdf" and similar names people give their files. */
export function metaFromFileName(name: string): Meta {
  let base = name.replace(/\.[a-z0-9]+$/i, "").replace(/_/g, " ").replace(/\((?:z-?lib(?:rary)?[^)]*|\d{1,2})\)/gi, "").replace(/\s+/g, " ").trim();
  const meta: Meta = {};
  const year = base.match(/[([]?\b(1[4-9]\d{2}|20\d{2})\b[)\]]?/);
  if (year) {
    meta.publication_date = year[1];
    const without = base.replace(year[0], " ").replace(/\s+/g, " ").replace(/^[\s\-–,.]+|[\s\-–,.]+$/g, "");
    if (/[a-z]{3}/i.test(without)) base = without;
  }
  const parts = base.split(/\s+[-–—]\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2 && looksLikeName(parts[0])) {
    meta.authors = splitAuthors(parts[0]);
    meta.title = parts.slice(1).join(" – ");
  } else if (parts.length === 2 && looksLikeName(parts[1])) {
    meta.authors = splitAuthors(parts[1]);
    meta.title = parts[0];
  } else {
    meta.title = base;
  }
  return meta;
}
const looksLikeName = (s: string) => {
  const words = s.replace(/,/g, " ").split(/\s+/).filter(Boolean);
  return words.length >= 1 && words.length <= 5 && !/^(the|a|an|on|of|in|introduction|sejarah|politik|history)$/i.test(words[0]) && words.every((w) => /^[A-Z\u00c0-\u00de]/.test(w) || /^(bin|binti|de|von|van|al|ibn|bt|b\.|and|&|dan)$/i.test(w));
};

// ───────────── EPUB ─────────────

async function extractEpub(data: Uint8Array): Promise<Extracted> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new Error("This EPUB could not be opened. The file may be damaged.");
  }
  const read = async (p: string) => zip.file(decodeURIComponent(p))?.async("string");
  const container = await read("META-INF/container.xml");
  const opfPath = container?.match(/full-path="([^"]+)"/)?.[1];
  const opf = opfPath && (await read(opfPath));
  if (!opfPath || !opf) throw new Error("This EPUB has no readable table of contents.");
  const dir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
  const resolve = (href: string) => new URL(href, `http://x/${dir}`).pathname.slice(1);

  const tags = (name: string) => [...opf.matchAll(new RegExp(`<(?:dc:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:dc:)?${name}>`, "gi"))].map((m) => decode(m[1]).trim()).filter(Boolean);
  const attr = (tag: string, a: string) => tag.match(new RegExp(`\\b${a}="([^"]*)"`))?.[1];
  const manifest = new Map<string, { href: string; type: string; props: string }>();
  for (const m of opf.matchAll(/<(?:opf:)?item\b[^>]*>/g)) {
    const id = attr(m[0], "id"), href = attr(m[0], "href");
    if (id && href) manifest.set(id, { href: resolve(href), type: attr(m[0], "media-type") ?? "", props: attr(m[0], "properties") ?? "" });
  }

  const sections: Section[] = [];
  let n = 0;
  for (const m of opf.matchAll(/<(?:opf:)?itemref\b[^>]*>/g)) {
    const entry = manifest.get(attr(m[0], "idref") ?? "");
    const html = entry && (await read(entry.href));
    if (!html) continue;
    const { document } = parseHTML(html);
    const text = blockText(document.body ?? document.documentElement);
    if (text.length < 40) continue;
    n++;
    const heading = document.querySelector("h1,h2,h3")?.textContent?.replace(/\s+/g, " ").trim();
    sections.push({ page: null, locator: heading ? heading.slice(0, 120) : `Section ${n}`, text });
  }

  const coverId = opf.match(/<meta\b[^>]*name="cover"[^>]*>/)?.[0];
  const coverEntry = [...manifest.values()].find((v) => v.props.includes("cover-image")) ?? (coverId ? manifest.get(attr(coverId, "content") ?? "") : undefined);
  const coverData = coverEntry && /^image\/(png|jpe?g|webp)$/.test(coverEntry.type) ? await zip.file(decodeURIComponent(coverEntry.href))?.async("uint8array") : undefined;
  const date = tags("date")[0]?.match(/^\d{4}(-\d{2}(-\d{2})?)?/)?.[0];
  return {
    sections, pages: null,
    meta: {
      title: tags("title")[0], authors: tags("creator").flatMap((c) => splitAuthors(c) ?? []), publisher: tags("publisher")[0],
      publication_date: date && !date.startsWith("0") ? date : undefined, isbn: findIsbn(tags("identifier").map((i) => `ISBN ${i.replace(/^urn:isbn:/i, "")}`).join("\n")),
    },
    cover: coverData ? { data: coverData, mime: coverEntry!.type } : null,
  };
}

const decode = (s: string) => parseHTML(`<html><body>${s}</body></html>`).document.body.textContent ?? "";

const BLOCK = new Set(["P", "DIV", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "SECTION", "ARTICLE", "TR", "BR", "PRE", "FIGCAPTION", "DT", "DD"]);
/** textContent runs paragraphs together; this keeps a break between block elements. */
function blockText(root: Node): string {
  let out = "";
  const stack: (Node | string)[] = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if (typeof node === "string") { out += node; continue; }
    if (node.nodeType === 3) { out += (node.textContent ?? "").replace(/\s+/g, " "); continue; }
    const name = (node as Element).tagName?.toUpperCase();
    if (name === "SCRIPT" || name === "STYLE" || name === "NOSCRIPT") continue;
    if (BLOCK.has(name)) { stack.push("\n\n"); out += "\n\n"; }
    for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
  }
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ───────────── DOCX and HTML ─────────────

async function extractDocx(data: Uint8Array): Promise<Extracted> {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(data) }).catch(() => {
    throw new Error("This Word document could not be opened. The file may be damaged.");
  });
  const core = await JSZip.loadAsync(data).then((z) => z.file("docProps/core.xml")?.async("string"));
  const tag = (n: string) => { const v = core?.match(new RegExp(`<${n}[^>]*>([^<]+)</${n}>`))?.[1]; return v && decode(v); };
  const title = tag("dc:title");
  return {
    ...blank, sections: [{ page: null, locator: null, text: value }],
    meta: { title: title && !junkTitle(title) ? title : undefined, authors: splitAuthors(tag("dc:creator") || undefined), publication_date: tag("dcterms:created")?.slice(0, 10) || undefined },
  };
}

export async function extractHtml(html: string, url: string): Promise<Extracted> {
  const { Readability } = await import("@mozilla/readability");
  const { document } = parseHTML(html);
  const meta = (...names: string[]) => {
    for (const n of names) {
      const v = document.querySelector(`meta[property="${n}"],meta[name="${n}"]`)?.getAttribute("content")?.trim();
      if (v) return v;
    }
  };
  const all = (n: string) => [...document.querySelectorAll(`meta[name="${n}"]`)].map((m) => m.getAttribute("content")?.trim()).filter((s): s is string => Boolean(s));
  let ld: Record<string, unknown> = {};
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const j = JSON.parse(s.textContent ?? "");
      const found = [j, ...(Array.isArray(j) ? j : []), ...(j["@graph"] ?? [])].find((o) => /Article|Report|Book|Video|Podcast/.test(String(o?.["@type"])));
      if (found) { ld = found; break; }
    } catch { /* malformed structured data is common; the meta tags still apply */ }
  }
  const ldAuthors = [ld.author].flat().map((a) => (typeof a === "string" ? a : (a as { name?: string })?.name)).filter((s): s is string => Boolean(s));
  const byline = meta("author", "article:author", "parsely-author");
  const cited = all("citation_author").flatMap((a) => splitAuthors(a) ?? []);
  const date = (meta("citation_publication_date", "citation_date", "article:published_time", "date", "dc.date") ?? (ld.datePublished as string | undefined))
    ?.replace(/\//g, "-").match(/^\d{4}(-\d{2}(-\d{2})?)?/)?.[0];
  let image = meta("og:image");
  try { image = image && new URL(image, url).href; } catch { image = undefined; }
  const title = meta("citation_title", "og:title") ?? document.querySelector("title")?.textContent?.trim();

  const article = new Readability(document as unknown as Document, { charThreshold: 200 }).parse();
  const text = article?.content ? blockText(parseHTML(`<html><body>${article.content}</body></html>`).document.body) : "";
  return {
    ...blank,
    sections: text ? [{ page: null, locator: null, text }] : [],
    meta: {
      title: title ?? article?.title ?? undefined,
      authors: cited.length ? cited : ldAuthors.length ? ldAuthors : byline && !/^https?:/.test(byline) ? splitAuthors(byline.replace(/^by\s+/i, "")) : undefined,
      publisher: meta("citation_journal_title", "og:site_name") ?? article?.siteName ?? new URL(url).hostname.replace(/^www\./, ""),
      publication_date: date, doi: meta("citation_doi"), description: meta("og:description", "description"), image,
    },
  };
}

// ───────────── chunking ─────────────

const TARGET = 1100;

/**
 * Splits text into passages of roughly 1,100 characters at paragraph or sentence boundaries.
 * A passage never spans two pages, so its page number is always exact.
 */
export function chunkSections(sections: Section[]): (Section & { idx: number })[] {
  const out: (Section & { idx: number })[] = [];
  for (const s of sections) {
    const text = s.text.replace(/\u0000/g, "").replace(/(\p{L})-\n(\p{Ll})/gu, "$1$2").replace(/[ \t\u00a0]+/g, " ").trim();
    if (!text) continue;
    const units = text.split(/\n{2,}/).flatMap((p) => (p.length <= TARGET ? [p] : p.replace(/([.!?]["'”’)]?)\s+(?=["'“‘(]?[\p{Lu}\d])/gu, "$1\u0001").split("\u0001")))
      .flatMap((u) => (u.length <= TARGET * 1.6 ? [u] : u.match(new RegExp(`[\\s\\S]{1,${TARGET}}(?:\\s|$)|[\\s\\S]{1,${TARGET}}`, "g")) ?? []));
    let buf = "";
    const flush = () => { if (buf.trim()) out.push({ page: s.page, locator: s.locator, text: buf.trim(), idx: out.length }); buf = ""; };
    for (const u of units) {
      if (buf && buf.length + u.length > TARGET) flush();
      buf += (buf ? " " : "") + u.trim();
    }
    // Fold a short tail into the previous passage of the same section rather than leaving a fragment.
    const prev = out[out.length - 1];
    if (buf.length < 200 && prev && prev.page === s.page && prev.locator === s.locator && prev.text.length < TARGET * 1.4 && units.length > 1) {
      prev.text += " " + buf.trim();
      buf = "";
    }
    flush();
  }
  return out;
}
