import type { Evidence } from "../types";

type Record_ = Omit<Evidence, "quote"> & { text: string };

const canon = (s: string) =>
  s.normalize("NFKC").toLowerCase()
    .replace(/[\u2018\u2019\u201a\u201b\u2032]/g, "'").replace(/[\u201c\u201d\u201e\u2033]/g, '"').replace(/[\u2010-\u2015]/g, "-")
    .replace(/\s+/g, " ").trim();

/** Does `quote` appear in `text`, ignoring case, spacing and typographic punctuation? An ellipsis may join two passages, in order. */
export function quoteAppears(quote: string, text: string): boolean {
  const hay = canon(text);
  const parts = canon(quote).replace(/^["']+|["']+$/g, "").split(/\s*(?:\[?\.\.\.\]?|\u2026)\s*/).map((p) => p.replace(/^[\s.,;:]+|[\s.,;:]+$/g, "")).filter(Boolean);
  if (parts.length === 0 || parts.join(" ").length < 8) return false;
  let at = 0;
  for (const p of parts) {
    const i = hay.indexOf(p, at);
    if (i < 0) return false;
    at = i + p.length;
  }
  return true;
}

/**
 * Gives each record a short label (E1, P4, S2) for the model to cite, then turns citations back
 * into links. Citations to unknown labels, or whose quotation is not in the record, are discarded.
 */
export class RefBook {
  private byAlias = new Map<string, Record_>();
  private counters: Record<string, number> = {};

  add(prefix: "E" | "P" | "S", rec: Record_): string {
    const n = (this.counters[prefix] = (this.counters[prefix] ?? 0) + 1);
    const alias = `${prefix}${n}`;
    this.byAlias.set(alias, rec);
    return alias;
  }
  get(alias: string) {
    return this.byAlias.get(alias.trim().replace(/^\[|\]$/g, ""));
  }
  resolve(list: { ref: string; quote: string }[]): Evidence[] {
    const out: Evidence[] = [];
    for (const { ref, quote } of list) {
      const rec = this.get(ref);
      if (!rec || !quoteAppears(quote, rec.text)) continue;
      if (out.some((e) => e.id === rec.id && e.quote === quote)) continue;
      const { text: _text, ...rest } = rec;
      out.push({ ...rest, quote: quote.trim() });
    }
    return out;
  }
}
