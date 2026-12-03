import { embedMissingMovies } from "@/lib/embeddings";
import { syncCatalog } from "@/lib/tmdb/sync";

/**
 * Nightly TMDB sync, run by Vercel Cron (see vercel.json): refreshes the
 * catalog and streaming availability, then embeds any new movies.
 * Vercel sends `Authorization: Bearer $CRON_SECRET`; anything else is rejected.
 */
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const catalog = await syncCatalog({ log: console.log });
    const embeddings = await embedMissingMovies({ log: console.log });
    console.log("Nightly sync done:", { catalog, embeddings });
    return Response.json({ ok: true, catalog, embeddings });
  } catch (err) {
    console.error("Nightly sync failed:", err);
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
