import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  mapWithConcurrency,
  tmdbFetch,
  type TmdbDiscoverPage,
  type TmdbGenre,
  type TmdbMovieDetails,
  type TmdbProvider,
} from "./client";

export const REGION = "US";

/**
 * The services users can choose. TMDB lists some services under several
 * provider IDs (ad tiers, Amazon/Roku channels), so each one has a canonical
 * ID (stored in streaming_services) plus variant IDs that count as the same
 * service when checking where a movie streams.
 */
export const SERVICES = [
  { id: 8, name: "Netflix", variants: [1796, 175] },
  { id: 15, name: "Hulu", variants: [] },
  { id: 1899, name: "HBO Max", variants: [1825] },
  { id: 337, name: "Disney+", variants: [] },
  { id: 9, name: "Prime Video", variants: [2100] },
  { id: 350, name: "Apple TV", variants: [2243] },
  { id: 2303, name: "Paramount+", variants: [2616, 582, 633] },
  { id: 386, name: "Peacock", variants: [387, 2553] },
] as const;

const canonicalServiceId = new Map<number, number>(
  SERVICES.flatMap((s) => [
    [s.id, s.id] as [number, number],
    ...s.variants.map((v) => [v, s.id] as [number, number]),
  ]),
);

export type SyncOptions = {
  /** Discover pages (20 movies each) fetched per service. */
  pagesPerService?: number;
  /** Parallel TMDB requests. TMDB allows roughly 40-50 per second. */
  concurrency?: number;
  /**
   * Delete availability rows this run didn't confirm. Turn off for small
   * test runs, which would otherwise remove most of a full catalog.
   */
  removeStale?: boolean;
  log?: (message: string) => void;
};

export type SyncResult = {
  genres: number;
  services: number;
  movies: number;
  availability: number;
  staleAvailabilityRemoved: number;
  failedMovies: number;
  seconds: number;
};

/**
 * Pulls genres, streaming services, popular subscription-streaming movies
 * and their US availability from TMDB into Postgres. Safe to re-run:
 * everything is upserted, and availability rows this run didn't confirm
 * are removed so movies that left a service stop being recommended.
 */
export async function syncCatalog(options: SyncOptions = {}): Promise<SyncResult> {
  const {
    pagesPerService = 15,
    concurrency = 10,
    removeStale = true,
    log = () => {},
  } = options;
  const started = Date.now();
  const runStartedAt = new Date(started).toISOString();
  const db = createAdminClient();

  // 1. Genres
  const { genres } = await tmdbFetch<{ genres: TmdbGenre[] }>("/genre/movie/list", {
    language: "en-US",
  });
  await upsert(db, "genres", genres.map(({ id, name }) => ({ id, name })), "id");
  log(`Genres: ${genres.length}`);

  // 2. Streaming services (names are ours; logos come from TMDB)
  const { results: providers } = await tmdbFetch<{ results: TmdbProvider[] }>(
    "/watch/providers/movie",
    { watch_region: REGION, language: "en-US" },
  );
  const logoById = new Map(providers.map((p) => [p.provider_id, p.logo_path]));
  await upsert(
    db,
    "streaming_services",
    SERVICES.map((s) => ({ id: s.id, name: s.name, logo_path: logoById.get(s.id) ?? null })),
    "id",
  );
  log(`Services: ${SERVICES.length}`);

  // 3. Popular movies included with each subscription
  const movieIds = new Set<number>();
  for (const service of SERVICES) {
    const providerIds = [service.id, ...service.variants].join("|");
    const pages = Array.from({ length: pagesPerService }, (_, i) => i + 1);
    let found = 0;
    await mapWithConcurrency(pages, concurrency, async (page) => {
      const data = await tmdbFetch<TmdbDiscoverPage>("/discover/movie", {
        watch_region: REGION,
        with_watch_providers: providerIds,
        with_watch_monetization_types: "flatrate",
        sort_by: "popularity.desc",
        include_adult: false,
        "with_runtime.gte": 40, // skip shorts
        language: "en-US",
        page,
      });
      for (const m of data.results) {
        if (!m.adult) {
          movieIds.add(m.id);
          found++;
        }
      }
    });
    log(`Discovered on ${service.name}: ${found}`);
  }
  log(`Unique movies to fetch: ${movieIds.size}`);

  // 4. Details for each movie: runtime, US certification, genres, US providers
  let failedMovies = 0;
  let done = 0;
  const details = await mapWithConcurrency([...movieIds], concurrency, async (id) => {
    try {
      return await tmdbFetch<TmdbMovieDetails>(`/movie/${id}`, {
        language: "en-US",
        append_to_response: "release_dates,watch/providers",
      });
    } catch {
      failedMovies++;
      return null;
    } finally {
      if (++done % 250 === 0) log(`  details ${done}/${movieIds.size}`);
    }
  });

  const movieRows = [];
  const genreRows = [];
  const availabilityRows = [];
  for (const m of details) {
    if (!m || m.adult || m.softcore) continue;

    movieRows.push(toMovieRow(m, runStartedAt));
    genreRows.push(...toMovieGenreRows(m));

    const serviceIds = new Set<number>();
    for (const p of m["watch/providers"]?.results[REGION]?.flatrate ?? []) {
      const serviceId = canonicalServiceId.get(p.provider_id);
      if (serviceId) serviceIds.add(serviceId);
    }
    for (const serviceId of serviceIds) {
      availabilityRows.push({
        movie_id: m.id,
        service_id: serviceId,
        region: REGION,
        synced_at: runStartedAt,
      });
    }
  }

  // 5. Save
  await upsert(db, "movies", movieRows, "id");
  await upsert(db, "movie_genres", genreRows, "movie_id,genre_id");
  await upsert(db, "movie_availability", availabilityRows, "movie_id,service_id,region");
  log(`Saved ${movieRows.length} movies, ${availabilityRows.length} availability rows`);

  // 6. Remove availability this run didn't confirm. Skipped if the run looks
  //    broken, so a TMDB outage can't wipe the catalog.
  let staleAvailabilityRemoved = 0;
  if (!removeStale) {
    log("Skipped removing stale availability (test run)");
  } else if (movieRows.length >= 100 && failedMovies <= movieIds.size * 0.1) {
    const { count, error } = await db
      .from("movie_availability")
      .delete({ count: "exact" })
      .eq("region", REGION)
      .lt("synced_at", runStartedAt);
    if (error) throw new Error(`Removing stale availability: ${error.message}`);
    staleAvailabilityRemoved = count ?? 0;
  } else {
    log("Skipped removing stale availability (too few movies or too many failures)");
  }

  return {
    genres: genres.length,
    services: SERVICES.length,
    movies: movieRows.length,
    availability: availabilityRows.length,
    staleAvailabilityRemoved,
    failedMovies,
    seconds: Math.round((Date.now() - started) / 1000),
  };
}

/** A `movies` row from TMDB details (fetched with append_to_response=release_dates). */
export function toMovieRow(m: TmdbMovieDetails, syncedAt: string) {
  return {
    id: m.id,
    title: m.title,
    overview: m.overview || null,
    release_date: m.release_date || null,
    runtime: m.runtime && m.runtime > 0 ? m.runtime : null,
    certification: usCertification(m),
    poster_path: m.poster_path,
    vote_average: m.vote_average ?? null,
    popularity: m.popularity ?? null,
    synced_at: syncedAt,
  };
}

export function toMovieGenreRows(m: TmdbMovieDetails) {
  return m.genres.map((g) => ({ movie_id: m.id, genre_id: g.id }));
}

/** US age rating, preferring the theatrical release, then digital, then any. */
function usCertification(m: TmdbMovieDetails): string | null {
  const us = m.release_dates?.results.find((r) => r.iso_3166_1 === REGION);
  const rated = (us?.release_dates ?? []).filter((d) => d.certification.trim());
  const pick =
    rated.find((d) => d.type === 3) ?? rated.find((d) => d.type === 4) ?? rated[0];
  return pick ? pick.certification.trim() : null;
}

async function upsert(
  db: ReturnType<typeof createAdminClient>,
  table: string,
  rows: Record<string, unknown>[],
  onConflict: string,
) {
  const BATCH = 500;
  for (let i = 0; i < rows.length; i += BATCH) {
    const { error } = await db
      .from(table)
      .upsert(rows.slice(i, i + BATCH), { onConflict });
    if (error) throw new Error(`Upserting ${table}: ${error.message}`);
  }
}
