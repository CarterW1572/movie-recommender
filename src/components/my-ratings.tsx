"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { rateMovie, removeRating } from "@/app/actions/movies";
import { Stars } from "@/components/stars";
import type { RatedMovie, RatingSort } from "@/lib/movies";

const SORT_LABELS: Record<RatingSort, string> = {
  recent: "Recently rated",
  highest: "Highest rated",
  lowest: "Lowest rated",
  title: "Title (A–Z)",
  latest: "Release date (latest)",
  earliest: "Release date (earliest)",
};

/**
 * Search box and sort menu for "Your ratings". Both live in the URL
 * (?q=&sort=), and changing either goes back to page 1.
 */
export function RatingsControls({ query, sort }: { query: string; sort: RatingSort }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState(query);
  const [pending, startTransition] = useTransition();
  const typed = useRef(false);
  // Back/Forward changes ?q= under us; show what the URL says.
  const [urlQuery, setUrlQuery] = useState(query);
  if (urlQuery !== query) {
    setUrlQuery(query);
    if (text.trim() !== query) setText(query);
  }

  function go(next: { q: string; sort: RatingSort }) {
    const params = new URLSearchParams();
    if (next.q) params.set("q", next.q);
    if (next.sort !== "recent") params.set("sort", next.sort);
    const qs = params.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  // Search 300ms after the user stops typing.
  useEffect(() => {
    if (!typed.current) return;
    const q = text.trim();
    if (q === query) return;
    const timer = setTimeout(() => go({ q, sort }), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when the text changes
  }, [text]);

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <input
        type="search"
        value={text}
        onChange={(e) => {
          typed.current = true;
          setText(e.target.value);
        }}
        maxLength={100}
        placeholder="Search your ratings…"
        aria-label="Search your ratings"
        className="min-w-0 flex-1 rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-zinc-500 dark:border-zinc-700"
      />
      <label className="flex items-center gap-2 text-sm text-zinc-500">
        Sort
        <select
          value={sort}
          onChange={(e) => go({ q: text.trim(), sort: e.target.value as RatingSort })}
          className="rounded-md border border-zinc-300 bg-transparent px-2 py-2 text-foreground dark:border-zinc-700"
        >
          {Object.entries(SORT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {pending && <span className="text-xs text-zinc-500">Loading…</span>}
    </div>
  );
}

/** One page of ratings, each with editable stars and a Remove button. */
export function RatedList({ movies }: { movies: RatedMovie[] }) {
  return (
    <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {movies.map((m) => (
        <RatedRow key={m.id} movie={m} />
      ))}
    </ul>
  );
}

function RatedRow({ movie }: { movie: RatedMovie }) {
  // Shown until the action's refreshed list arrives with the saved value.
  const [optimistic, setOptimistic] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function rate(rating: number) {
    setError(null);
    setOptimistic(rating);
    const res = await rateMovie(movie.id, rating);
    if (!res.ok) setError(res.error);
    setOptimistic(null);
  }

  async function remove() {
    setError(null);
    setRemoving(true);
    const res = await removeRating(movie.id);
    // On success the refreshed list no longer has this row.
    if (!res.ok) {
      setError(res.error);
      setRemoving(false);
    }
  }

  return (
    <li className={`flex flex-col gap-1 px-4 py-2 ${removing ? "opacity-40" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="truncate">
          {movie.title} {movie.year && <span className="text-zinc-500">({movie.year})</span>}
        </span>
        <span className="flex shrink-0 items-center gap-3">
          <Stars value={optimistic ?? movie.rating} onChange={rate} label={movie.title} />
          <button
            type="button"
            onClick={remove}
            disabled={removing}
            className="text-xs text-zinc-500 hover:underline"
          >
            Remove
          </button>
        </span>
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </li>
  );
}
