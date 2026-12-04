import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TryAgainForm } from "@/components/pick-form";
import { MovieCard } from "@/components/movie-card";
import { requireUser } from "@/lib/auth";
import { describeRequest } from "@/lib/format";
import { getPickRequest } from "@/lib/history";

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
        <h1 className="text-2xl font-semibold tracking-tight">
          {request.group ? (
            <>
              Picks for{" "}
              <Link href={`/groups/${request.group.id}`} className="underline">
                {request.group.name}
              </Link>
            </>
          ) : (
            "Your picks"
          )}
        </h1>
        {asked && <p className="text-sm text-zinc-500">You asked for: {asked}</p>}
      </header>

      <ol className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800">
        {request.picks.map((movie) => (
          <MovieCard key={movie.id} movie={movie} why={movie.why} />
        ))}
      </ol>

      <div className="flex flex-col items-center gap-3">
        <TryAgainForm
          filters={request.filters}
          prompt={request.prompt}
          exclude={request.picks.map((p) => p.id)}
          groupId={request.group?.id ?? null}
        />
        <Link
          href={request.group ? `/groups/${request.group.id}` : "/"}
          className="text-sm text-zinc-500 underline"
        >
          Change filters
        </Link>
      </div>
    </>
  );
}
