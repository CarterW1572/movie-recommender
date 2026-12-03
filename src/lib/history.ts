import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { PickFilters } from "@/lib/pick";

export type PickedMovie = {
  id: number;
  rank: number;
  why: string;
  title: string;
  year: string | null;
  runtime: number | null;
  certification: string | null;
  posterPath: string | null;
  genres: string[];
  /** Which of the user's services it's on (in their region). */
  services: string[];
};

export type PickRequest = {
  id: string;
  createdAt: string;
  prompt: string | null;
  filters: PickFilters;
  genreName: string | null;
  picks: PickedMovie[];
};

/** One saved "Pick for me" request with its picks, or null if it isn't the user's. */
export async function getPickRequest(userId: string, requestId: string): Promise<PickRequest | null> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return null;
  const supabase = await createClient();

  const [{ data: request }, { data: profile }, { data: myServices }] = await Promise.all([
    supabase
      .from("recommendation_requests")
      .select(
        `id, created_at, prompt, filters,
         recommendations (rank, explanation,
           movies (id, title, release_date, runtime, certification, poster_path,
             movie_genres (genres (name)),
             movie_availability (region, streaming_services (id, name))))`,
      )
      .eq("id", requestId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.from("profiles").select("region").eq("id", userId).single(),
    supabase.from("user_services").select("service_id").eq("user_id", userId),
  ]);
  if (!request) return null;

  const region = profile?.region ?? "US";
  const mine = new Set((myServices ?? []).map((s) => s.service_id as number));

  type Row = {
    rank: number;
    explanation: string;
    movies: {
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
    } | null;
  };

  const picks = (request.recommendations as unknown as Row[])
    .flatMap((r) => {
      const m = r.movies;
      if (!m) return [];
      return [
        {
          id: m.id,
          rank: r.rank,
          why: r.explanation,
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
        },
      ];
    })
    .sort((a, b) => a.rank - b.rank);

  const filters = (request.filters ?? {}) as PickFilters;
  let genreName: string | null = null;
  if (filters.genreId) {
    const { data: genre } = await supabase
      .from("genres")
      .select("name")
      .eq("id", filters.genreId)
      .maybeSingle();
    genreName = genre?.name ?? null;
  }

  return {
    id: request.id,
    createdAt: request.created_at,
    prompt: request.prompt,
    filters,
    genreName,
    picks,
  };
}
