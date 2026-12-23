import "server-only";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

export const supabaseConfigured = () => Boolean(SUPABASE_URL && SUPABASE_KEY);

/** An API key, a token, or a local `ant auth login` profile. */
export const aiConfigured = () =>
  Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE) ||
  existsSync(join(homedir(), ".config", "anthropic", "credentials"));

/** Optional allow-list for deployments on a public URL, so strangers cannot sign up and spend your API budget. */
export const emailAllowed = (email: string | undefined) => {
  const list = (process.env.ALLOWED_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.length === 0 || (email !== undefined && list.includes(email.toLowerCase()));
};
