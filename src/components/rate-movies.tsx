"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { rateMovie, removeRating, searchMovies } from "@/app/actions/movies";
import { Poster } from "@/components/poster";
import type { MovieCard, RatedMovie } from "@/lib/movies";

const SUGGESTIONS_SHOWN = 12;

export function RateMovies({
  suggestions,
  initialRatings,
  goal,
  finishHref,
  showRatedList = false,
}: {
  suggestions: MovieCard[];
  initialRatings: RatedMovie[];
  /** During onboarding: how many ratings unlock "Finish". */
  goal?: number;
  finishHref?: string;
  showRatedList?: boolean;
}) {
  const [rated, setRated] = useState(
    () => new Map(initialRatings.map((m) => [m.id, m])),
  );
  const [skipped, setSkipped] = useState<Set<number>>(() => new Set());
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MovieCard[] | null>(null);
  const [searching, startSearch] = useTransition();
  const latestQuery = useRef("");

  // Search TMDB 300ms after the user stops typing.
  useEffect(() => {
    const q = query.trim();
    latestQuery.current = q;
    if (q.length < 2) return;
    const timer = setTimeout(() => {
      startSearch(async () => {
        const found = await searchMovies(q);
        if (latestQuery.current === q) setResults(found);
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  async function rate(movie: MovieCard, rating: number) {
    setError(null);
    const previous = rated.get(movie.id);
    setRated((m) => new Map(m).set(movie.id, { ...movie, rating }));
    const res = await rateMovie(movie.id, rating);
    if (!res.ok) {
      setError(res.error);
      setRated((m) => {
        const copy = new Map(m);
        if (previous) copy.set(movie.id, previous);
        else copy.delete(movie.id);
        return copy;
      });
    }
  }

  async function unrate(movie: RatedMovie) {
    setError(null);
    setRated((m) => {
      const copy = new Map(m);
      copy.delete(movie.id);
      return copy;
    });
    const res = await removeRating(movie.id);
    if (!res.ok) {
      setError(res.error);
      setRated((m) => new Map(m).set(movie.id, movie));
    }
  }

  const showingSearch = query.trim().length >= 2 && results !== null;
  const visibleSuggestions = suggestions
    .filter((m) => !skipped.has(m.id) && !rated.has(m.id))
    .slice(0, SUGGESTIONS_SHOWN);
  const count = rated.size;

  return (
    <div className="flex flex-col gap-8">
      {goal !== undefined && finishHref && (
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-zinc-200 bg-background py-3 dark:border-zinc-800">
          <span className="text-sm">
            <strong>{Math.min(count, goal)}</strong> of {goal} rated
            {count > goal && <span className="text-zinc-500"> (+{count - goal} more)</span>}
          </span>
          {count >= goal ? (
            <Link
              href={finishHref}
              className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background"
            >
              Finish
            </Link>
          ) : (
            <span className="rounded-md bg-zinc-200 px-4 py-2 text-sm text-zinc-500 dark:bg-zinc-800">
              Finish
            </span>
          )}
        </div>
      )}

      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (e.target.value.trim().length < 2) setResults(null);
        }}
        placeholder="Search for a movie you've seen…"
        aria-label="Search movies"
        className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 outline-none focus:border-zinc-500 dark:border-zinc-700"
      />

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-zinc-500">
          {showingSearch
            ? searching
              ? "Searching…"
              : `Results for “${query.trim()}”`
            : "Have you seen these?"}
        </h2>
        {showingSearch && results.length === 0 && !searching ? (
          <p className="text-sm text-zinc-500">No movies found.</p>
        ) : (
          <MovieGrid
            movies={showingSearch ? results : visibleSuggestions}
            rated={rated}
            onRate={rate}
            onSkip={
              showingSearch
                ? undefined
                : (m) => setSkipped((s) => new Set(s).add(m.id))
            }
          />
        )}
      </section>

      {showRatedList && rated.size > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium text-zinc-500">Your ratings ({rated.size})</h2>
          <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {[...rated.values()].map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-2">
                <span className="truncate">
                  {m.title} {m.year && <span className="text-zinc-500">({m.year})</span>}
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <Stars value={m.rating} onChange={(r) => rate(m, r)} label={m.title} />
                  <button
                    type="button"
                    onClick={() => unrate(m)}
                    className="text-xs text-zinc-500 hover:underline"
                  >
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function MovieGrid({
  movies,
  rated,
  onRate,
  onSkip,
}: {
  movies: MovieCard[];
  rated: Map<number, RatedMovie>;
  onRate: (movie: MovieCard, rating: number) => void;
  onSkip?: (movie: MovieCard) => void;
}) {
  return (
    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
      {movies.map((m) => (
        <li key={m.id} className="flex flex-col gap-2">
          <Poster path={m.posterPath} title={m.title} />
          <p className="text-sm leading-tight">
            {m.title} {m.year && <span className="text-zinc-500">({m.year})</span>}
          </p>
          <div className="flex items-center justify-between">
            <Stars
              value={rated.get(m.id)?.rating ?? 0}
              onChange={(r) => onRate(m, r)}
              label={m.title}
            />
            {onSkip && (
              <button
                type="button"
                onClick={() => onSkip(m)}
                className="text-xs text-zinc-500 hover:underline"
              >
                Skip
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Stars({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (rating: number) => void;
  label: string;
}) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div className="flex" role="group" aria-label={`Rate ${label}`} onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          onMouseEnter={() => setHover(n)}
          aria-label={`${n} star${n > 1 ? "s" : ""}`}
          aria-pressed={value === n}
          className={`px-0.5 text-lg leading-none ${n <= shown ? "text-amber-500" : "text-zinc-300 dark:text-zinc-700"}`}
        >
          ★
        </button>
      ))}
    </div>
  );
}
