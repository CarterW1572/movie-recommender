import "server-only";
import { cacheLife } from "next/cache";
import { ensureMovieEmbedding } from "@/lib/embeddings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { tmdbFetch, type TmdbMovieDetails } from "@/lib/tmdb/client";
import { toMovieGenreRows, toMovieRow } from "@/lib/tmdb/sync";

/** What the UI needs to show a movie card. */
export type MovieCard = {
  id: number;
  title: string;
  year: string | null;
  posterPath: string | null;
};

export type RatedMovie = MovieCard & { rating: number };

export type ServiceOption = {
  id: number;
  name: string;
  logoPath: string | null;
};

type TmdbListMovie = {
  id: number;
  title: string;
  release_date?: string;
  poster_path: string | null;
  adult?: boolean;
};

function toCard(m: TmdbListMovie): MovieCard {
  return {
    id: m.id,
    title: m.title,
    year: m.release_date ? m.release_date.slice(0, 4) : null,
    posterPath: m.poster_path,
  };
}

/**
 * Widely seen movies (most TMDB votes) for quick rating during onboarding.
 * Same for everyone, so it's cached for a day.
 */
export async function getWellKnownMovies(): Promise<MovieCard[]> {
  "use cache";
  cacheLife("days");

  const pages = await Promise.all(
    [1, 2, 3].map((page) =>
      tmdbFetch<{ results: TmdbListMovie[] }>("/discover/movie", {
        sort_by: "vote_count.desc",
        include_adult: false,
        language: "en-US",
        page,
      }),
    ),
  );
  return pages.flatMap((p) => p.results).filter((m) => !m.adult).map(toCard);
}

/** Search TMDB by title. */
export async function searchTmdbMovies(query: string): Promise<MovieCard[]> {
  const data = await tmdbFetch<{ results: TmdbListMovie[] }>("/search/movie", {
    query,
    include_adult: false,
    language: "en-US",
    page: 1,
  });
  return data.results.filter((m) => !m.adult).slice(0, 12).map(toCard);
}

/**
 * Make sure a TMDB movie exists in our catalog so it can be rated.
 * Movies found through search may not be there yet; they're added from TMDB
 * (never from user input) with the secret key, since users can't write the
 * catalog. They get no availability rows, so they're never recommended.
 */
export async function ensureMovieInCatalog(movieId: number): Promise<boolean> {
  const admin = createAdminClient();
  const { data: existing, error: selectError } = await admin
    .from("movies")
    .select("id")
    .eq("id", movieId)
    .maybeSingle();
  if (selectError) console.error(`Checking movie ${movieId} failed:`, selectError.message);
  if (existing) return true;

  let details: TmdbMovieDetails;
  try {
    details = await tmdbFetch<TmdbMovieDetails>(`/movie/${movieId}`, {
      language: "en-US",
      append_to_response: "release_dates",
    });
  } catch (err) {
    console.error(`Loading movie ${movieId} from TMDB failed:`, err);
    return false;
  }
  if (details.adult) return false;

  const { error } = await admin
    .from("movies")
    .upsert(toMovieRow(details, new Date().toISOString()), { onConflict: "id" });
  if (error) {
    console.error(`Saving movie ${movieId} to the catalog failed:`, error.message);
    return false;
  }

  const genres = toMovieGenreRows(details);
  if (genres.length) {
    await admin.from("movie_genres").upsert(genres, { onConflict: "movie_id,genre_id" });
  }

  // Embed it now so it counts toward the user's taste vector right away.
  // Not fatal: the next sync embeds anything that was missed.
  try {
    await ensureMovieEmbedding(movieId);
  } catch (err) {
    console.error(`Embedding movie ${movieId} failed:`, err);
  }
  return true;
}

/** The streaming services users can choose, with logos. */
export async function getServiceOptions(): Promise<ServiceOption[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("streaming_services")
    .select("id, name, logo_path")
    .order("name");
  return (data ?? []).map((s) => ({ id: s.id, name: s.name, logoPath: s.logo_path }));
}

export type GenreOption = { id: number; name: string };

/** All movie genres, for the advanced search filter. */
export async function getGenres(): Promise<GenreOption[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("genres").select("id, name").order("name");
  return (data ?? []).map((g) => ({ id: g.id, name: g.name }));
}

/** Service IDs the logged-in user subscribes to. */
export async function getMyServiceIds(userId: string): Promise<number[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("user_services")
    .select("service_id")
    .eq("user_id", userId);
  return (data ?? []).map((r) => r.service_id);
}

/** How many movies the user has rated. */
export async function countMyRatings(userId: string): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("ratings")
    .select("movie_id", { count: "exact", head: true })
    .eq("user_id", userId);
  return count ?? 0;
}

/**
 * Every movie the user has rated, as movie id -> stars. Just ids, so it stays
 * small; used to hide rated suggestions and show stars on search results.
 */
export async function getMyRatingMap(userId: string): Promise<Record<number, number>> {
  const supabase = await createClient();
  const map: Record<number, number> = {};
  const CHUNK = 1000; // PostgREST's per-request row cap
  for (let from = 0; ; from += CHUNK) {
    const { data } = await supabase
      .from("ratings")
      .select("movie_id, rating")
      .eq("user_id", userId)
      .order("movie_id")
      .range(from, from + CHUNK - 1);
    for (const r of data ?? []) map[r.movie_id] = r.rating;
    if (!data || data.length < CHUNK) return map;
  }
}

export const RATINGS_PER_PAGE = 25;
export const RATING_SORTS = [
  "recent",
  "highest",
  "lowest",
  "title",
  "latest",
  "earliest",
] as const;
export type RatingSort = (typeof RATING_SORTS)[number];

export type RatingsPage = {
  movies: RatedMovie[];
  /** Ratings matching the search (all of them with no search). */
  total: number;
  /** The page shown; past-the-end pages fall back to the last one. */
  page: number;
  totalPages: number;
};

/** One page of the user's ratings, optionally filtered by title. */
export async function getMyRatingsPage(
  userId: string,
  { page, query, sort }: { page: number; query: string; sort: RatingSort },
): Promise<RatingsPage> {
  const supabase = await createClient();

  function matching(head = false) {
    let q = supabase
      .from("ratings")
      .select("rating, movies!inner (id, title, release_date, poster_path)", {
        count: "exact",
        head,
      })
      .eq("user_id", userId);
    if (query) q = q.ilike("movies.title", `%${escapeLike(query)}%`);
    return q;
  }

  function load(p: number) {
    let q = matching();
    if (sort === "title") q = q.order("movies(title)");
    if (sort === "highest") q = q.order("rating", { ascending: false });
    if (sort === "lowest") q = q.order("rating");
    // Movies without a release date go last either way.
    if (sort === "latest") q = q.order("movies(release_date)", { ascending: false, nullsFirst: false });
    if (sort === "earliest") q = q.order("movies(release_date)", { nullsFirst: false });
    // Most recently rated first, then by id so pages never overlap.
    q = q.order("rated_at", { ascending: false }).order("movie_id");
    const from = (p - 1) * RATINGS_PER_PAGE;
    return q.range(from, from + RATINGS_PER_PAGE - 1);
  }

  let result = await load(page);
  // A page past the end is rejected without a count; count separately then.
  const total = result.error ? ((await matching(true)).count ?? 0) : (result.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / RATINGS_PER_PAGE));
  if (page > totalPages) {
    page = totalPages;
    result = await load(page);
  }

  const movies = (result.data ?? []).flatMap((r) => {
    const m = r.movies as unknown as {
      id: number;
      title: string;
      release_date: string | null;
      poster_path: string | null;
    } | null;
    if (!m) return [];
    return [
      {
        id: m.id,
        title: m.title,
        year: m.release_date ? m.release_date.slice(0, 4) : null,
        posterPath: m.poster_path,
        rating: r.rating,
      },
    ];
  });
  return { movies, total, page, totalPages };
}

/** Escape LIKE wildcards so a search for "100%" matches literally. */
function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
