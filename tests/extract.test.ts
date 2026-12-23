import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { chunkSections, extractDocument, extractHtml, findIsbn, junkTitle, metaFromFileName, splitAuthors } from "@/lib/extract";
import { fetchPublic, isPrivateAddress } from "@/lib/fetch-public";
import http from "node:http";
import type { AddressInfo } from "node:net";

describe("file names", () => {
  it.each([
    ["Machiavelli - The Prince (1532).pdf", { title: "The Prince", authors: ["Machiavelli"], publication_date: "1532" }],
    ["The Road to Serfdom - Friedrich Hayek.epub", { title: "The Road to Serfdom", authors: ["Friedrich Hayek"] }],
    ["Imagined_Communities.pdf", { title: "Imagined Communities" }],
    ["Khoo Boo Teik - Paradoxes of Mahathirism (z-lib.org).pdf", { title: "Paradoxes of Mahathirism", authors: ["Khoo Boo Teik"] }],
    ["1984.pdf", { title: "1984", publication_date: "1984" }],
  ])("%s", (name, want) => expect(metaFromFileName(name)).toMatchObject(want));
});

describe("metadata helpers", () => {
  it("splits authors", () => {
    expect(splitAuthors("Hayek, F.A.")).toEqual(["F.A. Hayek"]);
    expect(splitAuthors("Alexander Hamilton, James Madison and John Jay")).toEqual(["Alexander Hamilton", "James Madison", "John Jay"]);
    expect(splitAuthors("Admin")).toBeUndefined();
  });
  it("checks ISBN digits", () => {
    expect(findIsbn("ISBN 978-0-306-40615-7 (pbk)")).toBe("9780306406157");
    expect(findIsbn("ISBN 978-0-306-40615-8")).toBeUndefined();
    expect(findIsbn("ISBN-10: 0-306-40615-2")).toBe("0306406152");
  });
  it("ignores exporter leftovers as titles", () => {
    expect(junkTitle("Microsoft Word - draft3.doc")).toBe(true);
    expect(junkTitle("The Prince")).toBe(false);
  });
});

describe("chunking", () => {
  const para = "The prince must learn how not to be good. ".repeat(20);
  it("never crosses a page and loses no text", () => {
    const sections = [{ page: 1, locator: null, text: `${para}\n\n${para}` }, { page: 2, locator: null, text: "Short page." }];
    const chunks = chunkSections(sections);
    expect(chunks.map((c) => c.idx)).toEqual(chunks.map((_, i) => i));
    expect(chunks.at(-1)).toMatchObject({ page: 2, text: "Short page." });
    const flat = (s: string) => s.replace(/\s+/g, "");
    expect(flat(chunks.map((c) => c.text).join(""))).toBe(flat(sections.map((s) => s.text).join("")));
    expect(Math.max(...chunks.map((c) => c.text.length))).toBeLessThan(1900);
  });
  it("survives text with no spaces or sentences", () => {
    const chunks = chunkSections([{ page: 1, locator: null, text: "字".repeat(5000) }]);
    expect(chunks.map((c) => c.text).join("")).toHaveLength(5000);
  });
  it("rejoins words split at a line end", () => expect(chunkSections([{ page: 1, locator: null, text: "institu-\ntional power" }])[0].text).toBe("institutional power"));
});

describe("formats", () => {
  it("reads an EPUB with chapters, metadata and cover", async () => {
    const z = new JSZip();
    z.file("META-INF/container.xml", '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>');
    z.file("OEBPS/content.opf", `<package><metadata><dc:title>On Liberty &amp; Other Essays</dc:title><dc:creator>Mill, John</dc:creator><dc:date>1859-01-01</dc:date></metadata>
      <manifest><item id="c" href="cover.png" media-type="image/png" properties="cover-image"/><item id="a" href="text/one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>`);
    z.file("OEBPS/cover.png", new Uint8Array([1, 2, 3]));
    z.file("OEBPS/text/one.xhtml", "<html><body><h1>Chapter 1</h1><p>The subject of this essay is civil liberty.</p><p>It is not the so-called liberty of the will.</p></body></html>");
    const x = await extractDocument(await z.generateAsync({ type: "uint8array" }), "mill.epub");
    expect(x.meta).toMatchObject({ title: "On Liberty & Other Essays", authors: ["John Mill"], publication_date: "1859-01-01" });
    expect(x.sections[0].locator).toBe("Chapter 1");
    expect(x.sections[0].text).toContain("civil liberty.\n\nIt is not");
    expect(x.cover?.mime).toBe("image/png");
  });
  it("reads article pages", async () => {
    const body = Array.from({ length: 8 }, (_, i) => `<p>Paragraph ${i} about local councils and the money they are allowed to spend on roads and schools each year.</p>`).join("");
    const x = await extractHtml(`<html><head><title>x</title><meta property="og:title" content="Who pays for the roads?"><meta property="og:site_name" content="The Paper"><meta name="author" content="By Siti Aminah"><meta property="article:published_time" content="2025-03-02T10:00:00Z"></head><body><nav>Menu</nav><article><h1>Who pays?</h1>${body}</article></body></html>`, "https://example.com/a");
    expect(x.meta).toMatchObject({ title: "Who pays for the roads?", publisher: "The Paper", authors: ["Siti Aminah"], publication_date: "2025-03-02" });
    expect(x.sections[0].text).toContain("Paragraph 7");
    expect(x.sections[0].text).not.toContain("Menu");
  });
  it("explains damaged and unsupported files", async () => {
    await expect(extractDocument(new Uint8Array([37, 80, 68, 70, 1]), "bad.pdf")).rejects.toThrow(/could not be opened/);
    await expect(extractDocument(new Uint8Array([1]), "x.epub")).rejects.toThrow(/could not be opened/);
    await expect(extractDocument(new Uint8Array([1]), "x.xls")).rejects.toThrow(/not supported/);
  });
});

describe("importing links", () => {
  it("recognises non-public addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:7f00:1"]) expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "2606:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });
  it("refuses private hosts, odd schemes and redirects to private hosts", async () => {
    await expect(fetchPublic("http://127.0.0.1/")).rejects.toThrow(/public internet/);
    await expect(fetchPublic("http://[::1]/")).rejects.toThrow(/public internet/);
    await expect(fetchPublic("http://2130706433/")).rejects.toThrow(/public internet/);
    await expect(fetchPublic("http://localhost/")).rejects.toThrow(/public internet/);
    await expect(fetchPublic("file:///etc/passwd")).rejects.toThrow(/http/);
    const srv = http.createServer((q, r) => (q.url === "/big" ? r.end(Buffer.alloc(5000)) : r.writeHead(302, { location: "http://169.254.169.254/latest" }).end())).listen(0, "127.0.0.1");
    await new Promise((ok) => srv.once("listening", ok));
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, allowIp = (ip: string) => ip === "127.0.0.1";
    await expect(fetchPublic(base, { allowIp })).rejects.toThrow(/public internet/);
    await expect(fetchPublic(`${base}/big`, { allowIp, maxBytes: 1000 })).rejects.toThrow(/too large/);
    srv.close();
  });
});
