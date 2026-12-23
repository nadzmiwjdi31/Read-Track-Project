import { NextResponse } from "next/server";
import { getDb } from "@/lib/supabase/server";

/** Completes email confirmation and password-reset links. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next") ?? "/";
  // Only paths on this site: "//evil.example" and absolute URLs are ignored.
  const target = /^\/(?![/\\])/.test(next) ? next : "/";
  if (code) {
    const { error } = await (await getDb()).auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(target, url.origin));
  }
  return NextResponse.redirect(new URL("/login?error=link", url.origin));
}
