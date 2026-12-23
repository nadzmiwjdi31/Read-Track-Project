import { redirect } from "next/navigation";
import { supabaseConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default function Setup() {
  if (supabaseConfigured()) redirect("/");
  return (
    <main className="mx-auto max-w-2xl px-6 py-20">
      <h1>Connect a database to begin</h1>
      <p className="mt-3 text-ink-2">Mindspace keeps your library, notes and files in a Supabase project that belongs to you. A free project is enough to start.</p>
      <ol className="mt-7 list-decimal space-y-4 pl-5">
        <li>Create a project at <a className="link" href="https://supabase.com/dashboard">supabase.com</a>.</li>
        <li>Open its SQL Editor, paste the contents of <code className="text-sm">supabase/migrations/20261223000000_mindspace.sql</code> and run it.</li>
        <li>Copy <code className="text-sm">.env.example</code> to <code className="text-sm">.env.local</code> and fill in <code className="text-sm">NEXT_PUBLIC_SUPABASE_URL</code> and <code className="text-sm">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> from the project&rsquo;s API settings.</li>
        <li>Restart the app and create your account.</li>
      </ol>
      <p className="mt-7 text-ink-2">The README covers this in more detail, including how to run everything on your own computer.</p>
    </main>
  );
}
