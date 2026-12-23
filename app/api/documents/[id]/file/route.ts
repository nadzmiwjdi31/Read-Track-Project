import { route } from "@/lib/http";
import { must } from "@/lib/supabase/server";

/** Redirects to a short-lived signed link for the stored file (or its cover, with ?cover=1). */
export const GET = route<{ id: string }>(async ({ db, req, params }) => {
  const cover = new URL(req.url).searchParams.has("cover");
  const item = must(await db.from("items").select("file_path, cover_path").eq("id", params.id).maybeSingle()) as { file_path: string | null; cover_path: string | null } | null;
  const path = cover ? item?.cover_path : item?.file_path;
  if (!path) return new Response("Not found", { status: 404 });
  const { signedUrl } = must(await db.storage.from("documents").createSignedUrl(path, 600));
  return new Response(null, { status: 302, headers: { location: signedUrl, "cache-control": "private, max-age=300" } });
});
