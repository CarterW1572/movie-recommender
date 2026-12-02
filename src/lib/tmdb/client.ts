import "server-only";

const BASE_URL = "https://api.themoviedb.org/3";
const MAX_ATTEMPTS = 4;

/**
 * GET a TMDB API path with the server's bearer token.
 * Retries rate limits (429) and server errors with backoff.
 */
export async function tmdbFetch<T>(
  path: string,
  params: Record<string, string | number | boolean> = {},
): Promise<T> {
  const token = process.env.TMDB_API_TOKEN;
  if (!token) throw new Error("TMDB_API_TOKEN is not set");

  const url = new URL(BASE_URL + path);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }

  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    if (res.ok) return (await res.json()) as T;

    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= MAX_ATTEMPTS) {
      throw new Error(`TMDB ${res.status} for ${path}`);
    }
    const retryAfter = Number(res.headers.get("retry-after"));
    const waitMs = retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt;
    await new Promise((r) => setTimeout(r, waitMs));
  }
}

/** Run `fn` over `items` with at most `limit` running at once. */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// ---- Response types (only the fields we use) ----

export type TmdbGenre = { id: number; name: string };

export type TmdbProvider = {
  provider_id: number;
  provider_name: string;
  logo_path: string | null;
};

export type TmdbDiscoverMovie = {
  id: number;
  adult?: boolean;
};

export type TmdbDiscoverPage = {
  page: number;
  total_pages: number;
  results: TmdbDiscoverMovie[];
};

export type TmdbMovieDetails = {
  id: number;
  title: string;
  overview: string | null;
  release_date: string | null;
  runtime: number | null;
  poster_path: string | null;
  vote_average: number | null;
  popularity: number | null;
  adult?: boolean;
  softcore?: boolean;
  genres: TmdbGenre[];
  release_dates?: {
    results: {
      iso_3166_1: string;
      release_dates: { certification: string; type: number }[];
    }[];
  };
  "watch/providers"?: {
    results: Record<string, { flatrate?: TmdbProvider[] } | undefined>;
  };
};
