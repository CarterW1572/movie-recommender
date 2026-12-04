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

/** The logged-in user's ratings, newest first. */
export async function getMyRatings(userId: string): Promise<RatedMovie[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("ratings")
    .select("rating, movies (id, title, release_date, poster_path)")
    .eq("user_id", userId)
    .order("rated_at", { ascending: false });

  return (data ?? []).flatMap((r) => {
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
}
