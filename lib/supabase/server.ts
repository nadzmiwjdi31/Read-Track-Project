import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL, emailAllowed, supabaseConfigured } from "../env";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DB = SupabaseClient<any, "public", any>;

export const getDb = cache(async (): Promise<DB> => {
  const store = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Server components cannot write cookies; proxy.ts refreshes the session instead.
        }
      },
    },
  });
});

export type SessionUser = { id: string; email: string };

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  if (!supabaseConfigured()) return null;
  const db = await getDb();
  const { data } = await db.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub || !emailAllowed(claims.email)) return null;
  return { id: claims.sub, email: claims.email ?? "" };
});

/** For pages: sends signed-out visitors to the login screen. */
export async function requirePage() {
  if (!supabaseConfigured()) redirect("/setup");
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return { user, db: await getDb() };
}

export class AuthError extends Error {}

/** For server actions and route handlers. */
export async function requireUser() {
  const user = await getSessionUser();
  if (!user) throw new AuthError("Your session has ended. Sign in again to continue.");
  return { user, db: await getDb() };
}

/** Unwraps a Supabase response, turning an error into an exception. */
export function must<T>(res: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (res.error) throw new Error(res.error.message);
  return res.data as NonNullable<T>;
}

/** PostgREST caps a response at 1,000 rows, so long result sets are read page by page. */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const size = 1000;
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const rows = must(await page(from, from + size - 1)) as T[];
    out.push(...rows);
    if (rows.length < size) return out;
  }
}
