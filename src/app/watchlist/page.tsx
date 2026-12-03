import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { MovieCard } from "@/components/movie-card";
import { requireUser } from "@/lib/auth";
import { getWatchlist } from "@/lib/history";

export const metadata: Metadata = { title: "Watchlist · MoviePicker" };

export default function WatchlistPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Watchlist</h1>
      <Suspense fallback={<p className="text-zinc-500">Loading your watchlist…</p>}>
        <Watchlist />
      </Suspense>
    </main>
  );
}

async function Watchlist() {
  const user = await requireUser();
  const movies = await getWatchlist(user.id);

  if (movies.length === 0) {
    return (
      <p className="text-zinc-500">
        Nothing saved yet. Use <strong>+ Watchlist</strong> on a pick to save it for later.{" "}
        <Link href="/" className="underline">
          Get some picks
        </Link>
      </p>
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800">
      {movies.map((movie) => (
        <MovieCard key={movie.id} movie={movie} />
      ))}
    </ul>
  );
}
