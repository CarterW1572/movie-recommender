import type { Metadata } from "next";
import { Suspense } from "react";
import { RateMovies } from "@/components/rate-movies";
import { requireUser } from "@/lib/auth";
import { getMyRatingMap, getWellKnownMovies } from "@/lib/movies";

export const metadata: Metadata = { title: "Rate some movies · MoviePicker" };

const RATING_GOAL = 5;

export default function OnboardingRatePage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-12">
      <header className="flex flex-col gap-2">
        <p className="text-sm text-zinc-500">Step 2 of 2</p>
        <h1 className="text-2xl font-semibold tracking-tight">Rate a few movies you&apos;ve seen</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Rate at least {RATING_GOAL} so we can learn your taste. Skip anything you haven&apos;t
          seen.
        </p>
      </header>
      <Suspense fallback={<p className="text-zinc-500">Loading movies…</p>}>
        <Rater />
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
  return (
    <RateMovies
      suggestions={suggestions}
      initialRatings={ratings}
      goal={RATING_GOAL}
      finishHref="/"
    />
  );
}
