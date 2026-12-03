import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TryAgainForm } from "@/components/pick-form";
import { Poster } from "@/components/poster";
import { requireUser } from "@/lib/auth";
import { formatRuntime } from "@/lib/format";
import { getPickRequest, type PickedMovie } from "@/lib/history";
import type { PickFilters } from "@/lib/pick";

export const metadata: Metadata = { title: "Your picks · MoviePicker" };

export default function PicksPage({ params }: PageProps<"/picks/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-12">
      <Suspense fallback={<p className="text-zinc-500">Loading your picks…</p>}>
        <Picks params={params} />
      </Suspense>
    </main>
  );
}

async function Picks({ params }: { params: PageProps<"/picks/[id]">["params"] }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  const request = await getPickRequest(user.id, id);
  if (!request) notFound();

  const asked = describeRequest(request.prompt, request.filters, request.genreName);

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Your picks</h1>
        {asked && <p className="text-sm text-zinc-500">{asked}</p>}
      </header>

      <ol className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800">
        {request.picks.map((movie) => (
          <PickCard key={movie.id} movie={movie} />
        ))}
      </ol>

      <div className="flex flex-col items-center gap-3">
        <TryAgainForm
          filters={request.filters}
          prompt={request.prompt}
          exclude={request.picks.map((p) => p.id)}
        />
        <Link href="/" className="text-sm text-zinc-500 underline">
          Change filters
        </Link>
      </div>
    </>
  );
}

function PickCard({ movie }: { movie: PickedMovie }) {
  const details = [
    movie.runtime && formatRuntime(movie.runtime),
    movie.certification,
    movie.genres.slice(0, 3).join(", "),
  ].filter(Boolean);

  return (
    <li className="flex gap-4 py-6 first:pt-0">
      <div className="w-24 shrink-0 sm:w-32">
        <Poster path={movie.posterPath} title={movie.title} />
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="text-lg font-semibold leading-tight">
          {movie.title}
          {movie.year && <span className="font-normal text-zinc-500"> ({movie.year})</span>}
        </h2>
        {details.length > 0 && <p className="text-sm text-zinc-500">{details.join(" · ")}</p>}
        {movie.services.length > 0 && (
          <p className="text-sm">📺 On {movie.services.join(", ")}</p>
        )}
        <p className="text-zinc-700 dark:text-zinc-300">
          <span className="font-medium">Why: </span>
          {movie.why}
        </p>
        <a
          href={`https://www.themoviedb.org/movie/${movie.id}/watch?locale=US`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 self-start rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-zinc-700"
        >
          ▶ Where to watch
        </a>
      </div>
    </li>
  );
}

/** "You asked for: something funny · Comedy · under 2h" */
function describeRequest(
  prompt: string | null,
  f: PickFilters,
  genreName: string | null,
): string | null {
  const parts = [
    prompt && `“${prompt}”`,
    genreName,
    f.maxRuntime && `under ${formatRuntime(f.maxRuntime)}`,
    (f.minYear || f.maxYear) && `${f.minYear ?? "any"}–${f.maxYear ?? "now"}`,
    f.maxCertification && (f.maxCertification === "G" ? "rated G" : `up to ${f.maxCertification}`),  ].filter(Boolean);
  return parts.length ? `You asked for: ${parts.join(" · ")}` : null;
}
