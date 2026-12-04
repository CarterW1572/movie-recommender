"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { ensureMovieInCatalog, searchTmdbMovies, type MovieCard } from "@/lib/movies";
import { createClient } from "@/lib/supabase/server";
import { SERVICES } from "@/lib/tmdb/sync";

type Result = { ok: true } | { ok: false; error: string };

const validServiceIds = new Set<number>(SERVICES.map((s) => s.id));

function isMovieId(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}

/**
 * Save (or change) the logged-in user's 1–5 star rating for a movie.
 * Changing stars keeps the original rated_at, so "recently rated" means first rated.
 */
export async function rateMovie(movieId: number, rating: number): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please log in again." };
  if (!isMovieId(movieId) || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, error: "Invalid rating." };
  }

  if (!(await ensureMovieInCatalog(movieId))) {
    return { ok: false, error: "Couldn't load that movie from TMDB. Try again." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("ratings").upsert(
    { user_id: user.id, movie_id: movieId, rating },
    { onConflict: "user_id,movie_id" },
  );
  if (error) return { ok: false, error: "Couldn't save your rating. Try again." };
  refresh(); // Updates the "Your ratings" list on /rate.
  return { ok: true };
}

export async function removeRating(movieId: number): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please log in again." };
  if (!isMovieId(movieId)) return { ok: false, error: "Invalid movie." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("ratings")
    .delete()
    .eq("user_id", user.id)
    .eq("movie_id", movieId);
  if (error) return { ok: false, error: "Couldn't remove your rating. Try again." };
  refresh();
  return { ok: true };
}

export async function searchMovies(query: string): Promise<MovieCard[]> {
  const user = await getCurrentUser();
  const q = String(query ?? "").trim().slice(0, 100);
  if (!user || q.length < 2) return [];
  try {
    return await searchTmdbMovies(q);
  } catch {
    return [];
  }
}

export type ServicesFormState = { error?: string; saved?: boolean };

/**
 * Replace the user's streaming services with the checked ones.
 * During onboarding (`next=rate`) it continues to the rating step;
 * on /me it stays on the page and shows "Saved".
 */
export async function saveServices(
  _prev: ServicesFormState,
  formData: FormData,
): Promise<ServicesFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const ids = [...new Set(formData.getAll("service").map(Number))].filter((id) =>
    validServiceIds.has(id),
  );
  if (ids.length === 0) return { error: "Pick at least one service." };

  const supabase = await createClient();
  const { error: insertError } = await supabase
    .from("user_services")
    .upsert(
      ids.map((service_id) => ({ user_id: user.id, service_id })),
      { onConflict: "user_id,service_id", ignoreDuplicates: true },
    );
  const { error: deleteError } = await supabase
    .from("user_services")
    .delete()
    .eq("user_id", user.id)
    .not("service_id", "in", `(${ids.join(",")})`);
  if (insertError || deleteError) {
    return { error: "Couldn't save your services. Try again." };
  }

  if (formData.get("next") === "rate") redirect("/onboarding/rate");
  refresh();
  return { saved: true };
}
