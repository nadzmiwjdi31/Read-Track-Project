import "server-only";
import { DEFAULT_SUBJECTS } from "./constants";
import { must, type DB } from "./supabase/server";
import type { Insight, InsightKind } from "./types";

export async function getSettings(db: DB) {
  const { data } = await db.from("user_settings").select("custom_subjects, dashboard_widgets, embedding_model").maybeSingle();
  const custom = (data?.custom_subjects ?? []) as string[];
  return { custom, subjects: [...DEFAULT_SUBJECTS, ...custom], widgets: data?.dashboard_widgets as { id: string; on: boolean }[] | null, embeddingModel: (data?.embedding_model ?? null) as string | null };
}

export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
export type SP = Promise<Record<string, string | string[] | undefined>>;
export const withParams = (base: string, cur: Record<string, string>, change: Record<string, string>) => {
  const p = new URLSearchParams(Object.entries({ ...cur, ...change }).filter(([, v]) => v));
  return p.size ? `${base}?${p}` : base;
};

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export async function getInsights(db: DB, kinds: InsightKind[], opts: { all?: boolean; limit?: number } = {}): Promise<Insight[]> {
  let q = db.from("insights").select("*").in("kind", kinds);
  if (!opts.all) q = q.neq("status", "dismissed");
  return must(await q.order("created_at", { ascending: false }).limit(opts.limit ?? 200)) as Insight[];
}
