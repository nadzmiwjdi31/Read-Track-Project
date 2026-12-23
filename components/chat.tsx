"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUp } from "lucide-react";
import type { ChatEvent } from "@/lib/ai/chat";
import type { ChatMessage, Citation } from "@/lib/types";
import { ErrorText, NeedsKey, Spinner } from "./client";
import { evidenceHref, evidencePlace } from "./ui";

type Msg = Pick<ChatMessage, "role" | "content" | "citations" | "scope"> & { id: string };
const BEYOND = /^##\s*Beyond your records\s*$/im;

function Rendered({ text, citations, id }: { text: string; citations: Citation[]; id: string }) {
  // "[^3]" becomes a link the renderer turns into a numbered reference.
  const md = text.replace(/\s*\[\^(\d+)\]/g, (_, n) => `[${n}](#cite-${n})`);
  return (
    <Markdown remarkPlugins={[remarkGfm]} components={{
      a: ({ href, children }) => {
        const n = href?.match(/^#cite-(\d+)$/)?.[1];
        if (!n) return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
        const c = citations.find((x) => x.n === Number(n));
        return <sup><a href={`#${id}-${n}`} title={c ? `${c.label}: “${c.quote.slice(0, 220)}”` : undefined} className="ml-0.5 rounded-[3px] bg-wash px-1 text-[0.82em] font-medium text-navy no-underline hover:bg-navy hover:text-white">{n}</a></sup>;
      },
    }}>{md}</Markdown>
  );
}

export function Answer({ m }: { m: Msg }) {
  const at = m.content.search(BEYOND);
  const own = at < 0 ? m.content : m.content.slice(0, at), beyond = at < 0 ? "" : m.content.slice(at).replace(BEYOND, "").trim();
  return (
    <div className="space-y-4">
      <div className="prose-ms"><Rendered text={own} citations={m.citations} id={m.id} /></div>
      {beyond && (
        <div className="inferred px-4 py-3.5">
          <p className="mb-2 text-sm font-semibold text-inferred">Beyond your records: the model&rsquo;s general knowledge, not from your library</p>
          <div className="prose-ms text-sm"><Rendered text={beyond} citations={m.citations} id={m.id} /></div>
        </div>
      )}
      {m.citations.length > 0 && (
        <details open={m.citations.length <= 4} className="text-sm">
          <summary className="text-ink-2 hover:text-ink">{m.citations.length} {m.citations.length === 1 ? "source" : "sources"} from your records</summary>
          <ol className="mt-2 space-y-2">
            {m.citations.map((c) => (
              <li key={c.n} id={`${m.id}-${c.n}`} className="flex scroll-mt-20 gap-2.5 rounded target:bg-wash"><span className="w-5 shrink-0 text-right text-ink-3 tabular-nums">{c.n}</span>
                <span><Link className="link" href={evidenceHref(c)}>{c.label}{evidencePlace(c) ? `, ${evidencePlace(c)}` : ""}</Link><span className="mt-0.5 line-clamp-3 font-serif text-base leading-snug text-ink-2">“{c.quote}”</span></span></li>
            ))}
          </ol>
        </details>
      )}
      {typeof m.scope.passages === "number" && Number(m.scope.passages) < Number(m.scope.passages_total) && <p className="text-xs text-ink-3">Answered from the {String(m.scope.passages)} most relevant of {String(m.scope.passages_total)} passages.</p>}
      {typeof m.scope.notes_read === "string" && <p className="text-xs text-ink-3">Read {m.scope.notes_read} matching notes.</p>}
    </div>
  );
}

export function Chat({ chatId, itemId, initial, examples, configured, long }: { chatId: string | null; itemId: string | null; initial: Msg[]; examples: string[]; configured: boolean; long?: boolean }) {
  const [messages, setMessages] = useState<Msg[]>(initial);
  const [live, setLive] = useState<Msg | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [whole, setWhole] = useState(false);
  const chat = useRef(chatId);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const busy = status !== null;
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { if (messages.length > initial.length) end.current?.scrollIntoView({ block: "nearest" }); }, [messages.length, initial.length]);

  async function ask(question: string) {
    if (!question.trim() || busy) return;
    const n = messages.length;
    setError(null); setStatus("Starting"); setDraft("");
    setMessages((m) => [...m, { id: `u${n}`, role: "user", content: question, citations: [], scope: {} }]);
    let cur: Msg = { id: `a${n}`, role: "assistant", content: "", citations: [], scope: {} };
    const ctrl = (abort.current = new AbortController());
    try {
      const res = await fetch("/api/chat", { method: "POST", signal: ctrl.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: chat.current, item_id: itemId, question, whole }) });
      if (!res.ok || !res.body) throw new Error((await res.json()).error);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "", finished = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += value;
        const lines = buf.split("\n");
        buf = lines.pop()!;
        for (const line of lines) {
          const ev = JSON.parse(line) as ChatEvent | { t: "chat"; v: string };
          if (ev.t === "status") setStatus(ev.v);
          else if (ev.t === "text") { cur = { ...cur, content: cur.content + ev.v }; setStatus("Writing"); setLive(cur); }
          else if (ev.t === "cite") cur = { ...cur, citations: [...cur.citations, ev.v] };
          else if (ev.t === "chat") chat.current = ev.v;
          else if (ev.t === "error") throw new Error(ev.v);
          else if (ev.t === "done") { finished = true; cur = { ...cur, id: ev.id, scope: ev.scope }; }
        }
      }
      if (!finished) throw new Error("The connection closed before the answer was complete. Ask again.");
      setMessages((m) => [...m, cur]);
      if (!itemId && !chatId) router.replace(`/assistant?chat=${chat.current}`, { scroll: false });
      else router.refresh();
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setError(e instanceof TypeError ? "The server could not be reached. Check your connection and try again." : (e as Error).message);
      setMessages((m) => m.slice(0, n));
      setDraft(question);
    } finally {
      setLive(null); setStatus(null);
    }
  }

  return (
    <div className="space-y-7">
      {messages.length === 0 && !live && (
        <ul className="divide-y divide-line border-y border-line">
          {examples.map((q) => <li key={q}><button type="button" disabled={!configured} className="w-full py-2.5 text-left font-serif text-lg text-ink-2 transition-colors not-disabled:hover:text-navy" onClick={() => ask(q)}>{q}</button></li>)}
        </ul>
      )}
      <div className="space-y-7">
        {messages.map((m) => (
          <Fragment key={m.id}>{m.role === "user" ? <p className="max-w-[60ch] font-serif text-xl leading-snug font-medium whitespace-pre-wrap">{m.content}</p> : <Answer m={m} />}</Fragment>
        ))}
        {live && <Answer m={live} />}
        {busy && <p role="status" className="flex items-center gap-2 text-sm text-ink-2"><Spinner />{status}</p>}
        <div ref={end} />
      </div>
      <form className="sticky bottom-4" action={() => ask(draft)}>
        <div className="panel p-2 shadow-[0_6px_20px_-12px_rgb(35_39_46/0.4)] focus-within:border-navy-2">
          <textarea aria-label="Your question" rows={2} value={draft} disabled={!configured} onChange={(e) => setDraft(e.target.value)} placeholder={itemId ? "Ask about this work" : "Ask about anything you have read, noted or thought"}
            className="w-full resize-none bg-transparent px-2 py-1.5 outline-none focus-visible:outline-none" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(draft); } }} />
          <div className="flex items-center justify-between gap-3 px-1">
            {long ? <label className="flex items-center gap-2 text-sm text-ink-2"><input type="checkbox" className="accent-navy" checked={whole} onChange={(e) => setWhole(e.target.checked)} />Read the whole document (slower, costs more)</label> : <span />}
            {configured ? <button className="btn btn-primary" disabled={busy || !draft.trim()}><ArrowUp size={15} aria-hidden />Ask</button> : <NeedsKey label="Ask" />}
          </div>
        </div>
      </form>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
