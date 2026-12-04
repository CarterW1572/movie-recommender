import type { Metadata } from "next";
import { Suspense } from "react";
import { RatedList, RatingsControls } from "@/components/my-ratings";
import { Pagination, parsePage } from "@/components/pagination";
import { RateMovies } from "@/components/rate-movies";
import { requireUser } from "@/lib/auth";
import {
  countMyRatings,
  getMyRatingMap,
  getMyRatingsPage,
  getWellKnownMovies,
  RATING_SORTS,
  type RatingSort,
} from "@/lib/movies";

export const metadata: Metadata = { title: "Rate movies · MoviePicker" };

type SearchParams = PageProps<"/rate">["searchParams"];

export default function RatePage({ searchParams }: PageProps<"/rate">) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Rate movies</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          The more you rate, the better your picks get.
        </p>
      </header>
      <Suspense fallback={<p className="text-zinc-500">Loading movies…</p>}>
        <Rater />
      </Suspense>
      <Suspense fallback={<p className="text-zinc-500">Loading your ratings…</p>}>
        <MyRatings searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Rater() {
  const user = await requireUser();
  const [suggestions, ratings] = await Promise.all([
    getWellKnownMovies(),
    getMyRatingMap(user.id),
  ]);
  return <RateMovies suggestions={suggestions} initialRatings={ratings} />;
}

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

async function MyRatings({ searchParams }: { searchParams: SearchParams }) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  const query = first(params.q).trim().slice(0, 100);
  const sortParam = first(params.sort);
  const sort: RatingSort = (RATING_SORTS as readonly string[]).includes(sortParam)
    ? (sortParam as RatingSort)
    : "recent";

  const [{ movies, total, page, totalPages }, everything] = await Promise.all([
    getMyRatingsPage(user.id, { page: parsePage(params.page), query, sort }),
    query ? countMyRatings(user.id) : null,
  ]);
  const allCount = everything ?? total;
  if (allCount === 0) return null;

  // Page links keep the search and sort, and jump back to this section.
  function href(p: number) {
    const qs = new URLSearchParams();
    if (query) qs.set("q", query);
    if (sort !== "recent") qs.set("sort", sort);
    if (p > 1) qs.set("page", String(p));
    const s = qs.toString();
    return `/rate${s ? `?${s}` : ""}#your-ratings`;
  }

  return (
    <section id="your-ratings" className="flex scroll-mt-4 flex-col gap-3">
      <h2 className="text-sm font-medium text-zinc-500">
        Your ratings ({allCount}){query && ` · ${total} matching “${query}”`}
      </h2>
      <RatingsControls query={query} sort={sort} />
      {movies.length === 0 ? (
        <p className="text-sm text-zinc-500">None of your ratings match “{query}”.</p>
      ) : (
        <RatedList movies={movies} />
      )}
      <Pagination page={page} totalPages={totalPages} href={href} />
    </section>
  );
}
