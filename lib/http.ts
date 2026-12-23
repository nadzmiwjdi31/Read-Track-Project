import "server-only";
import { AuthError, requireUser, type DB, type SessionUser } from "./supabase/server";

/** Wraps a JSON route: requires a session and turns exceptions into readable errors. */
export function route<C>(fn: (ctx: { db: DB; user: SessionUser; req: Request; params: C }) => Promise<unknown>) {
  return async (req: Request, ctx: { params: Promise<C> }) => {
    try {
      const { db, user } = await requireUser();
      const out = await fn({ db, user, req, params: await ctx.params });
      return out instanceof Response ? out : Response.json(out ?? { ok: true });
    } catch (e) {
      const status = e instanceof AuthError ? 401 : 400;
      if (status !== 401) console.error(e);
      return Response.json({ error: e instanceof Error ? e.message : "Something went wrong." }, { status });
    }
  };
}
