import type { Metadata } from "next";
import { DEFAULT_SUBJECTS } from "@/lib/constants";
import { getSettings } from "@/lib/data";
import { embeddingModelName, pendingCounts } from "@/lib/embed";
import { aiConfigured } from "@/lib/env";
import { MODEL } from "@/lib/ai/client";
import { must, requirePage } from "@/lib/supabase/server";
import { DemoButton } from "@/components/demo-button";
import { IndexTools, PasswordForm, SubjectForm } from "@/components/settings-forms";
import { Notice, PageHeader, Section, plural } from "@/components/ui";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { db } = await requirePage();
  const month = `${new Date().toISOString().slice(0, 7)}-01`;
  const [s, pending, runs, demo, chunks] = await Promise.all([
    getSettings(db), pendingCounts(db), db.from("ai_runs").select("input_tokens, cached_tokens, output_tokens").gte("created_at", month).limit(1000),
    db.from("items").select("id", { count: "exact", head: true }).eq("is_demo", true), db.from("chunks").select("id", { count: "exact", head: true }),
  ]);
  const use = (must(runs) as { input_tokens: number; cached_tokens: number; output_tokens: number }[]).reduce((a, r) => ({ n: a.n + 1, i: a.i + r.input_tokens, c: a.c + r.cached_tokens, o: a.o + r.output_tokens }), { n: 0, i: 0, c: 0, o: 0 });
  const fmt = (n: number) => n.toLocaleString("en"), on = aiConfigured();
  return (
    <>
      <PageHeader title="Settings" />
      <div className="max-w-3xl space-y-11">
        <Section title="Subjects" id="subjects"><p className="mb-3 text-ink-2">Built in: {DEFAULT_SUBJECTS.join(", ")}. Add your own below.</p><SubjectForm initial={s.custom} /></Section>

        <Section title="AI" id="ai">
          {on ? <div className="space-y-2"><p>Connected to Anthropic, using {MODEL}.</p><p className="text-ink-2">This month: {plural(use.n, "request")}, {fmt(use.i)} tokens read, {fmt(use.c)} reused from cache, {fmt(use.o)} written. Your Anthropic account shows the cost.</p><p className="text-ink-2">Documents and notes are sent to Anthropic only when you press a button that says AI will read them, ask a question, or leave the title-page option ticked while importing.</p></div>
            : <Notice><p className="font-semibold text-ink">AI is not connected.</p><p className="mt-1">Everything else works without it. To turn it on:</p><ol className="mt-2 list-decimal space-y-1 pl-5"><li>Create a key at <a className="link" href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">platform.claude.com</a>. Use of the key is billed to that account.</li><li>Add <code>ANTHROPIC_API_KEY=…</code> to <code>.env.local</code>, or to your host&rsquo;s environment variables.</li><li>Restart the app.</li></ol></Notice>}
        </Section>

        <Section title="Search index">
          <p className="mb-3 text-ink-2">{plural(chunks.count ?? 0, "passage")} stored from your documents. {pending.total ? `${plural(pending.total, "record")} not yet searchable by meaning; ${pending.total === 1 ? "it" : "they"} can still be found by word.` : "Everything is searchable by meaning."} Model: {embeddingModelName()}.</p>
          {s.embeddingModel && s.embeddingModel !== embeddingModelName() && <div className="mb-3"><Notice tone="bad">Your records were indexed with a different model ({s.embeddingModel}). Search by meaning will be unreliable until you rebuild the index.</Notice></div>}
          <IndexTools pending={pending.total} />
        </Section>

        <Section title="Export your records"><p className="mb-3 text-ink-2">Everything you have written and collected, in open formats. Uploaded files stay in your storage and are not part of the export.</p><div className="flex flex-wrap gap-2"><a className="btn btn-plain" href="/api/export?format=markdown">Markdown files (works with Obsidian)</a><a className="btn btn-plain" href="/api/export?format=json">Complete data as JSON</a></div></Section>

        <Section title="Demonstration data"><p className="mb-3 text-ink-2">{demo.count ? "The demonstration library is loaded. Its records are labelled “Demo”. Removing it leaves your own records untouched." : "Loads twelve real works and an imaginary reader’s notes, all labelled “Demo”, so you can see each module in use."}</p><DemoButton remove={Boolean(demo.count)} /></Section>

        <Section title="Change password" id="password"><PasswordForm /></Section>
      </div>
    </>
  );
}
