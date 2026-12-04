"use client";

import { useState } from "react";
import { setDismissed, setWatchlisted, type DismissReason } from "@/app/actions/lists";
import { rateMovie } from "@/app/actions/movies";
import { Stars } from "@/components/stars";

type Status = {
  watchlisted: boolean;
  dismissed: DismissReason | null;
  rating: number | null;
};

const button =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900";
const active = "border-foreground bg-zinc-100 dark:bg-zinc-900";

/**
 * Watchlist / Seen it / Not interested buttons for a movie card.
 * Updates show immediately and roll back if saving fails.
 */
export function MovieActions({
  movieId,
  title,
  initial,
}: {
  movieId: number;
  title: string;
  initial: Status;
}) {
  const [status, setStatus] = useState<Status>(initial);
  const [error, setError] = useState<string | null>(null);

  async function update(next: Partial<Status>, save: () => Promise<{ ok: boolean; error?: string }>) {
    const previous = status;
    setError(null);
    setStatus({ ...status, ...next });
    const res = await save();
    if (!res.ok) {
      setStatus(previous);
      setError(res.error ?? "Something went wrong.");
    }
  }

  const toggleWatchlist = () =>
    update({ watchlisted: !status.watchlisted }, () => setWatchlisted(movieId, !status.watchlisted));
  const dismiss = (reason: DismissReason | null) =>
    update({ dismissed: reason }, () => setDismissed(movieId, reason));
  const rate = (rating: number) => update({ rating }, () => rateMovie(movieId, rating));
  // Rated movies count as seen too (they can come back as rewatches).
  const rated = status.rating !== null;
  const seen = status.dismissed === "seen" || rated;

  if (status.dismissed === "not_interested") {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-sm text-zinc-500">
          Got it, we won&apos;t recommend this again.{" "}
          <button type="button" onClick={() => dismiss(null)} className="underline">
            Undo
          </button>
        </p>
        <ErrorText error={error} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={toggleWatchlist}
          aria-pressed={status.watchlisted}
          className={`${button} ${status.watchlisted ? active : ""}`}
        >
          {status.watchlisted ? "✓ On watchlist" : "+ Watchlist"}
        </button>
        <button
          type="button"
          onClick={() => dismiss(status.dismissed === "seen" ? null : "seen")}
          aria-pressed={seen}
          disabled={rated && status.dismissed !== "seen"}
          title={rated ? "You've rated this movie" : undefined}
          className={`${button} ${seen ? active : ""}`}
        >
          {seen ? "✓ Seen it" : "Seen it"}
        </button>
        {!seen && (
          <button type="button" onClick={() => dismiss("not_interested")} className={button}>
            🚫 Not interested
          </button>
        )}
      </div>
      {seen && (
        <div className="flex items-center gap-2 text-sm text-zinc-500">
          {status.rating ? "Your rating:" : "Rate it to improve your picks:"}
          <Stars value={status.rating ?? 0} onChange={rate} label={title} />
        </div>
      )}
      <ErrorText error={error} />
    </div>
  );
}

function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-red-600">
      {error}
    </p>
  );
}
