import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export const EMBEDDING_MODEL = "text-embedding-3-small"; // 1536 dimensions
const OPENAI_BATCH = 100; // inputs per OpenAI request
const DB_PAGE = 500; // movies fetched per round
const MAX_ATTEMPTS = 4;

type MovieForEmbedding = {
  id: number;
  title: string;
  overview: string | null;
  release_date: string | null;
  movie_genres: { genres: { name: string } | null }[];
};

const MOVIE_SELECT =
  "id, title, overview, release_date, movie_genres(genres(name)), movie_embeddings!left(movie_id)";

/** The text that gets embedded: title, year, genres and overview. */
export function embeddingText(m: MovieForEmbedding): string {
  const year = m.release_date ? ` (${m.release_date.slice(0, 4)})` : "";
  const genres = m.movie_genres.map((g) => g.genres?.name).filter(Boolean).join(", ");
  return [
    `${m.title}${year}`,
    genres && `Genres: ${genres}`,
    m.overview && m.overview.trim(),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Embed texts with OpenAI, retrying rate limits and server errors. */
async function openaiEmbed(inputs: string[]): Promise<number[][]> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY is not set");

  for (let attempt = 1; ; attempt++) {
    const res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input: inputs }),
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });

    if (res.ok) {
      const body = (await res.json()) as { data: { index: number; embedding: number[] }[] };
      const out = new Array<number[]>(inputs.length);
      for (const d of body.data) out[d.index] = d.embedding;
      return out;
    }

    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= MAX_ATTEMPTS) {
      const detail = await res.text().catch(() => "");
      throw new Error(`OpenAI embeddings ${res.status}: ${detail.slice(0, 200)}`);
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
}

async function embedAndSave(
  db: ReturnType<typeof createAdminClient>,
  movies: MovieForEmbedding[],
) {
  for (let i = 0; i < movies.length; i += OPENAI_BATCH) {
    const batch = movies.slice(i, i + OPENAI_BATCH);
    const vectors = await openaiEmbed(batch.map(embeddingText));
    const { error } = await db.from("movie_embeddings").upsert(
      batch.map((m, j) => ({
        movie_id: m.id,
        embedding: JSON.stringify(vectors[j]),
        model: EMBEDDING_MODEL,
      })),
      { onConflict: "movie_id" },
    );
    if (error) throw new Error(`Saving embeddings: ${error.message}`);
  }
}

/**
 * Embed every catalog movie that doesn't have an embedding yet.
 * Safe to re-run; each movie is only embedded once.
 */
export async function embedMissingMovies(
  options: { log?: (message: string) => void } = {},
): Promise<{ embedded: number; seconds: number }> {
  const { log = () => {} } = options;
  const started = Date.now();
  const db = createAdminClient();
  let embedded = 0;

  for (;;) {
    const { data, error } = await db
      .from("movies")
      .select(MOVIE_SELECT)
      .is("movie_embeddings", null)
      .order("id")
      .limit(DB_PAGE);
    if (error) throw new Error(`Loading movies: ${error.message}`);
    const movies = (data ?? []) as unknown as MovieForEmbedding[];
    if (movies.length === 0) break;

    await embedAndSave(db, movies);
    embedded += movies.length;
    log(`  embedded ${embedded}`);
  }

  return { embedded, seconds: Math.round((Date.now() - started) / 1000) };
}

/** Embed one movie if it has no embedding yet (used when a user rates a searched movie). */
export async function ensureMovieEmbedding(movieId: number): Promise<void> {
  const db = createAdminClient();
  const { data, error } = await db
    .from("movies")
    .select(MOVIE_SELECT)
    .eq("id", movieId)
    .is("movie_embeddings", null)
    .maybeSingle();
  if (error) throw new Error(`Loading movie ${movieId}: ${error.message}`);
  if (data) await embedAndSave(db, [data as unknown as MovieForEmbedding]);
}
