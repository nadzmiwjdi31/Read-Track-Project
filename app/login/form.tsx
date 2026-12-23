"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { browserDb } from "@/lib/supabase/client";
import { ErrorText, Label, Spinner } from "@/components/client";

type Mode = "in" | "up" | "reset";
const COPY: Record<Mode, { title: string; button: string }> = { in: { title: "Sign in", button: "Sign in" }, up: { title: "Create your account", button: "Create account" }, reset: { title: "Reset your password", button: "Send reset link" } };

export function LoginForm({ linkError }: { linkError: boolean }) {
  const [mode, setMode] = useState<Mode>("in");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(linkError ? "That link has expired or was already used. Request a new one." : null);
  const [note, setNote] = useState<string | null>(null);
  const router = useRouter();

  async function submit(form: FormData) {
    const email = String(form.get("email")).trim(), password = String(form.get("password") ?? "");
    setBusy(true); setError(null); setNote(null);
    const auth = browserDb().auth;
    const redirectTo = `${window.location.origin}/auth/callback`;
    try {
      if (mode === "in") {
        const { error } = await auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === "up") {
        const { data, error } = await auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } });
        if (error) throw error;
        if (!data.session) return setNote("Check your email for a link to confirm your address, then sign in.");
      } else {
        const { error } = await auth.resetPasswordForEmail(email, { redirectTo: `${redirectTo}?next=/settings%23password` });
        if (error) throw error;
        return setNote("If that address has an account, a reset link is on its way.");
      }
      router.push("/");
      router.refresh();
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      setError(/invalid login/i.test(m) ? "That email and password do not match an account." : /fetch/i.test(m) ? "The database could not be reached. Check NEXT_PUBLIC_SUPABASE_URL and your connection." : m || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }
  const swap = (m: Mode, label: string) => <button type="button" className="link text-sm" onClick={() => { setMode(m); setError(null); setNote(null); }}>{label}</button>;

  return (
    <form action={submit} className="w-full max-w-sm">
      <h1>{COPY[mode].title}</h1>
      <div className="mt-6 space-y-4">
        <div><Label htmlFor="email">Email</Label><input id="email" name="email" type="email" required autoComplete="email" className="field" /></div>
        {mode !== "reset" && <div><Label htmlFor="password" hint={mode === "up" ? "At least 6 characters" : undefined}>Password</Label><input id="password" name="password" type="password" required minLength={6} autoComplete={mode === "up" ? "new-password" : "current-password"} className="field" /></div>}
        <ErrorText>{error}</ErrorText>
        {note && <p role="status" className="text-sm text-good">{note}</p>}
        <button className="btn btn-primary w-full py-2" disabled={busy}>{busy && <Spinner />}{COPY[mode].button}</button>
      </div>
      <div className="mt-5 flex flex-wrap justify-between gap-3">
        {mode === "in" ? <>{swap("up", "Create an account")}{swap("reset", "Forgot your password?")}</> : swap("in", "Back to sign in")}
      </div>
    </form>
  );
}
