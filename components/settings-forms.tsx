"use client";

import { useState } from "react";
import { runIndex, saveSettings } from "@/lib/actions";
import { browserDb } from "@/lib/supabase/client";
import { ErrorText, Label, Spinner, TagInput, useAct } from "./client";

export function SubjectForm({ initial }: { initial: string[] }) {
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(false);
  const { pending, error, run } = useAct();
  return <div className="space-y-3"><Label htmlFor="subj">Your subjects</Label><TagInput id="subj" value={v} onChange={(x) => { setV(x); setSaved(false); }} placeholder="Constitutional law, linguistics" /><div className="flex items-center gap-3"><button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => saveSettings({ custom_subjects: v }), () => setSaved(true))}>{pending && <Spinner />}Save subjects</button>{saved && <span role="status" className="text-sm text-good">Saved</span>}<ErrorText>{error}</ErrorText></div></div>;
}

export function IndexTools({ pending: left }: { pending: number }) {
  const { pending, error, run } = useAct();
  const [note, setNote] = useState<string | null>(null);
  const go = (rebuild: boolean) => run(() => runIndex(rebuild), (r) => { if (r.remaining) go(false); else setNote("The index is complete."); });
  return <div className="flex flex-wrap items-center gap-3">{left > 0 && <button type="button" className="btn btn-primary" disabled={pending} onClick={() => go(false)}>{pending && <Spinner />}Index {left.toLocaleString("en")} remaining</button>}<button type="button" className="btn btn-plain" disabled={pending} onClick={() => go(true)}>{pending && <Spinner />}Rebuild the whole index</button>{note && !pending && <span role="status" className="text-sm text-good">{note}</span>}<ErrorText>{error}</ErrorText></div>;
}

export function PasswordForm() {
  const [state, setState] = useState<{ busy?: boolean; ok?: boolean; error?: string }>({});
  return (
    <form className="max-w-sm space-y-3" action={async (f) => { setState({ busy: true }); const { error } = await browserDb().auth.updateUser({ password: String(f.get("password")) }); setState(error ? { error: error.message } : { ok: true }); }}>
      <div><Label htmlFor="pw" hint="At least 6 characters">New password</Label><input id="pw" name="password" type="password" minLength={6} required autoComplete="new-password" className="field" /></div>
      <div className="flex items-center gap-3"><button className="btn btn-plain" disabled={state.busy}>{state.busy && <Spinner />}Change password</button>{state.ok && <span role="status" className="text-sm text-good">Password changed</span>}<ErrorText>{state.error}</ErrorText></div>
    </form>
  );
}
