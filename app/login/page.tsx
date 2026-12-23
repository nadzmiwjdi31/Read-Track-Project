import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/env";
import { LoginForm } from "./form";

export const metadata: Metadata = { title: "Sign in" };

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!supabaseConfigured()) redirect("/setup");
  if (await getSessionUser()) redirect("/");
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.15fr_1fr]">
      <div className="flex flex-col justify-between bg-navy p-8 text-white lg:p-14">
        <p className="font-serif text-2xl font-medium">Mindspace</p>
        <div className="my-12 max-w-lg space-y-3 font-serif text-3xl leading-tight">
          <p>What have I learned?</p>
          <p>How do I think, and why this way?</p>
          <p>What am I missing?</p>
        </div>
        <p className="max-w-md text-sm text-white/80">Your library, notes and documents are visible only to your own account.</p>
      </div>
      <div className="flex items-center p-8 lg:p-14"><LoginForm linkError={(await searchParams).error === "link"} /></div>
    </main>
  );
}
