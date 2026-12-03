"use server";

import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; error: string };

export type DismissReason = "seen" | "not_interested";

function isMovieId(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}

/** Add a movie to (or remove it from) the logged-in user's watchlist. */
export async function setWatchlisted(movieId: number, on: boolean): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please log in again." };
  if (!isMovieId(movieId)) return { ok: false, error: "Invalid movie." };

  const supabase = await createClient();
  const { error } = on
    ? await supabase
        .from("watchlist")
        .upsert(
          { user_id: user.id, movie_id: movieId },
          { onConflict: "user_id,movie_id", ignoreDuplicates: true },
        )
    : await supabase.from("watchlist").delete().eq("user_id", user.id).eq("movie_id", movieId);
  if (error) return { ok: false, error: "Couldn't update your watchlist. Try again." };
  return { ok: true };
}

/**
 * Mark a movie "seen" or "not interested" so it's never recommended again,
 * or pass null to undo. Only movies already in the catalog (e.g. from a
 * pick or the watchlist) can be dismissed.
 */
export async function setDismissed(movieId: number, reason: DismissReason | null): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please log in again." };
  if (!isMovieId(movieId) || (reason !== null && reason !== "seen" && reason !== "not_interested")) {
    return { ok: false, error: "Invalid request." };
  }

  const supabase = await createClient();
  const { error } = reason
    ? await supabase.from("dismissed_movies").upsert(
        {
          user_id: user.id,
          movie_id: movieId,
          reason,
          dismissed_at: new Date().toISOString(),
        },
        { onConflict: "user_id,movie_id" },
      )
    : await supabase
        .from("dismissed_movies")
        .delete()
        .eq("user_id", user.id)
        .eq("movie_id", movieId);
  if (error) return { ok: false, error: "Couldn't save that. Try again." };
  return { ok: true };
}
