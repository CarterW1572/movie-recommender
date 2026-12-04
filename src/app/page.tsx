import Link from "next/link";
import { Suspense } from "react";
import { PickForm } from "@/components/pick-form";
import { getCurrentUser } from "@/lib/auth";
import { getMyGroups } from "@/lib/groups";
import { countMyRatings, getGenres, getMyServiceIds } from "@/lib/movies";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-10 px-6 py-16">
      <header className="flex flex-col gap-3 text-center">
        <h1 className="text-4xl font-semibold tracking-tight">What should I watch tonight?</h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          Pick something to watch on <em>your</em> streaming services in under a minute.
        </p>
      </header>

      {/* Reads the login cookie, so it streams in after the static shell. */}
      <Suspense fallback={<div className="h-14" />}>
        <PickOrSignUp />
      </Suspense>
    </main>
  );
}

async function PickOrSignUp() {
  const user = await getCurrentUser();

  if (!user) {
    return (
      <div className="flex justify-center gap-4">
        <Link
          href="/signup"
          className="rounded-full bg-foreground px-6 py-3 font-medium text-background"
        >
          Sign up
        </Link>
        <Link href="/login" className="rounded-full border border-zinc-300 px-6 py-3 dark:border-zinc-700">
          Log in
        </Link>
      </div>
    );
  }

  const [services, ratingCount, genres, groups] = await Promise.all([
    getMyServiceIds(user.id),
    countMyRatings(user.id),
    getGenres(),
    getMyGroups(user.id),
  ]);

  if (services.length === 0) {
    return (
      <p className="text-center">
        First,{" "}
        <Link href="/onboarding" className="underline">
          choose your streaming services
        </Link>
        .
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PickForm genres={genres} groups={groups} />
      {ratingCount < 5 && (
        <p className="text-center text-sm text-zinc-500">
          Tip:{" "}
          <Link href="/rate" className="underline">
            rate a few more movies
          </Link>{" "}
          for better picks.
        </p>
      )}
    </div>
  );
}
