import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LocalTime } from "@/components/local-time";
import { Poster } from "@/components/poster";
import { requireUser } from "@/lib/auth";
import { describeRequest } from "@/lib/format";
import { getHistory } from "@/lib/history";

export const metadata: Metadata = { title: "History · MoviePicker" };

export default function HistoryPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Your past picks</h1>
      <Suspense fallback={<p className="text-zinc-500">Loading your history…</p>}>
        <History />
      </Suspense>
    </main>
  );
}

async function History() {
  const user = await requireUser();
  const entries = await getHistory(user.id);

  if (entries.length === 0) {
    return (
      <p className="text-zinc-500">
        No picks yet.{" "}
        <Link href="/" className="underline">
          Get your first picks
        </Link>
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-4">
      {entries.map((entry) => (
        <li key={entry.id}>
          <Link
            href={`/picks/${entry.id}`}
            className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
              <span>
                {entry.groupName && <span className="font-medium">{entry.groupName} · </span>}
                {describeRequest(entry.prompt, entry.filters) ?? (entry.groupName ? "Group pick" : "Pick for me")}
              </span>
              <LocalTime iso={entry.createdAt} className="text-zinc-500" />
            </div>
            <div className="flex gap-3">
              {entry.picks.map((p) => (
                <div key={p.id} className="w-20 sm:w-24" title={p.title}>
                  <Poster path={p.posterPath} title={p.title} />
                </div>
              ))}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
