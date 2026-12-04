import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { PickFilters } from "@/lib/pick";

/** A movie with what the UI shows on a card, plus the user's status for it. */
export type UserMovie = {
  id: number;
  title: string;
  year: string | null;
  runtime: number | null;
  certification: string | null;
  posterPath: string | null;
  genres: string[];
  /** Which of the user's services it's on (in their region). */
  services: string[];
  watchlisted: boolean;
  dismissed: "seen" | "not_interested" | null;
  rating: number | null;
};

export type PickedMovie = UserMovie & { rank: number; why: string };

export type PickRequest = {
  id: string;
  createdAt: string;
  prompt: string | null;
  filters: PickFilters;
  genreName: string | null;
  /** The group it was for (null for solo picks or a deleted group). */
  group: { id: string; name: string } | null;
  picks: PickedMovie[];
};

type Db = Awaited<ReturnType<typeof createClient>>;

/** Movie details plus the user's watchlist / dismissed / rating status, keyed by id. */
async function getUserMovies(db: Db, userId: string, ids: number[]): Promise<Map<number, UserMovie>> {
  if (ids.length === 0) return new Map();

  const [movies, profile, myServices, watchlist, dismissed, ratings] = await Promise.all([
    db
      .from("movies")
      .select(
        `id, title, release_date, runtime, certification, poster_path,
         movie_genres (genres (name)),
         movie_availability (region, streaming_services (id, name))`,
      )
      .in("id", ids),
    db.from("profiles").select("region").eq("id", userId).single(),
    db.from("user_services").select("service_id").eq("user_id", userId),
    db.from("watchlist").select("movie_id").eq("user_id", userId).in("movie_id", ids),
    db.from("dismissed_movies").select("movie_id, reason").eq("user_id", userId).in("movie_id", ids),
    db.from("ratings").select("movie_id, rating").eq("user_id", userId).in("movie_id", ids),
  ]);
  if (movies.error) throw new Error(`Loading movies: ${movies.error.message}`);

  const region = profile.data?.region ?? "US";
  const mine = new Set((myServices.data ?? []).map((s) => s.service_id as number));
  const onWatchlist = new Set((watchlist.data ?? []).map((w) => w.movie_id as number));
  const dismissedBy = new Map((dismissed.data ?? []).map((d) => [d.movie_id as number, d.reason]));
  const ratingBy = new Map((ratings.data ?? []).map((r) => [r.movie_id as number, r.rating as number]));

  type Row = {
    id: number;
    title: string;
    release_date: string | null;
    runtime: number | null;
    certification: string | null;
    poster_path: string | null;
    movie_genres: { genres: { name: string } | null }[];
    movie_availability: {
      region: string;
      streaming_services: { id: number; name: string } | null;
    }[];
  };

  return new Map(
    (movies.data as unknown as Row[]).map((m) => [
      m.id,
      {
        id: m.id,
        title: m.title,
        year: m.release_date ? m.release_date.slice(0, 4) : null,
        runtime: m.runtime,
        certification: m.certification,
        posterPath: m.poster_path,
        genres: m.movie_genres.map((g) => g.genres?.name).filter((g): g is string => !!g),
        services: m.movie_availability
          .filter((a) => a.region === region && a.streaming_services && mine.has(a.streaming_services.id))
          .map((a) => a.streaming_services!.name)
          .sort(),
        watchlisted: onWatchlist.has(m.id),
        dismissed: (dismissedBy.get(m.id) as UserMovie["dismissed"]) ?? null,
        rating: ratingBy.get(m.id) ?? null,
      },
    ]),
  );
}

/** One saved "Pick for me" request with its picks, or null if it isn't the user's. */
export async function getPickRequest(userId: string, requestId: string): Promise<PickRequest | null> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return null;
  const supabase = await createClient();

  const { data: request } = await supabase
    .from("recommendation_requests")
    .select(
      "id, created_at, prompt, filters, groups (id, name), recommendations (rank, explanation, movie_id)",
    )
    .eq("id", requestId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!request) return null;

  const recs = request.recommendations as { rank: number; explanation: string; movie_id: number }[];
  const filters = (request.filters ?? {}) as PickFilters;
  const [movies, genreName] = await Promise.all([
    getUserMovies(supabase, userId, recs.map((r) => r.movie_id)),
    filters.genreId ? getGenreName(supabase, filters.genreId) : null,
  ]);

  const picks = recs
    .flatMap((r) => {
      const m = movies.get(r.movie_id);
      return m ? [{ ...m, rank: r.rank, why: r.explanation }] : [];
    })
    .sort((a, b) => a.rank - b.rank);

  return {
    id: request.id,
    createdAt: request.created_at,
    prompt: request.prompt,
    filters,
    genreName,
    group: (request.groups as unknown as { id: string; name: string } | null) ?? null,
    picks,
  };
}

async function getGenreName(db: Db, genreId: number): Promise<string | null> {
  const { data } = await db.from("genres").select("name").eq("id", genreId).maybeSingle();
  return data?.name ?? null;
}

/** The user's watchlist, most recently added first. */
export async function getWatchlist(userId: string): Promise<UserMovie[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("watchlist")
    .select("movie_id")
    .eq("user_id", userId)
    .order("added_at", { ascending: false });
  const ids = (data ?? []).map((w) => w.movie_id as number);
  const movies = await getUserMovies(supabase, userId, ids);
  return ids.flatMap((id) => movies.get(id) ?? []);
}

export type HistoryEntry = {
  id: string;
  createdAt: string;
  prompt: string | null;
  filters: PickFilters;
  groupName: string | null;
  picks: { id: number; title: string; posterPath: string | null }[];
};

export const HISTORY_PER_PAGE = 25;

export type HistoryPage = {
  entries: HistoryEntry[];
  /** The page shown; past-the-end pages fall back to the last one. */
  page: number;
  totalPages: number;
};

/** One page of the user's past "Pick for me" requests, newest first. */
export async function getHistory(userId: string, page: number): Promise<HistoryPage> {
  const supabase = await createClient();

  function load(p: number) {
    const from = (p - 1) * HISTORY_PER_PAGE;
    return supabase
      .from("recommendation_requests")
      .select(
        "id, created_at, prompt, filters, groups (name), recommendations (rank, movies (id, title, poster_path))",
        { count: "exact" },
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + HISTORY_PER_PAGE - 1);
  }

  let result = await load(page);
  // A page past the end is rejected without a count; count separately then.
  const total = result.error
    ? ((
        await supabase
          .from("recommendation_requests")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
      ).count ?? 0)
    : (result.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / HISTORY_PER_PAGE));
  if (page > totalPages) {
    page = totalPages;
    result = await load(page);
  }

  type Rec = { rank: number; movies: { id: number; title: string; poster_path: string | null } | null };
  const entries = (result.data ?? []).map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    prompt: r.prompt,
    filters: (r.filters ?? {}) as PickFilters,
    groupName: (r.groups as unknown as { name: string } | null)?.name ?? null,
    picks: (r.recommendations as unknown as Rec[])
      .filter((rec) => rec.movies)
      .sort((a, b) => a.rank - b.rank)
      .map((rec) => ({
        id: rec.movies!.id,
        title: rec.movies!.title,
        posterPath: rec.movies!.poster_path,
      })),
  }));
  return { entries, page, totalPages };
}
