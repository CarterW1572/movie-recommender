"use client";

import { useActionState, useState } from "react";
import { pickForMe, type PickFormState } from "@/app/actions/pick";
import { formatRuntime } from "@/lib/format";
import type { GenreOption } from "@/lib/movies";
import type { PickFilters, SeenMode, WatchlistMode } from "@/lib/pick";

const RUNTIMES = [90, 105, 120, 150];
const CERTIFICATIONS = ["G", "PG", "PG-13", "R"];

/** "Pick from" choices; the last one only makes sense for groups. */
const WATCHLIST_OPTIONS: { value: WatchlistMode | ""; solo: string; group: string | null }[] = [
  { value: "", solo: "Anything", group: "Anything" },
  { value: "prefer", solo: "Prefer my watchlist", group: "Prefer our watchlists" },
  { value: "only", solo: "Only my watchlist", group: "Anyone's watchlist" },
  { value: "everyone", solo: "", group: "Everyone's watchlist" },
];

/** "Already seen" choices; "some_new" only makes sense for groups. */
const SEEN_OPTIONS: { value: SeenMode | ""; solo: string; group: string }[] = [
  { value: "", solo: "New to me", group: "New to everyone" },
  { value: "some_new", solo: "", group: "New to at least one of us" },
  { value: "include", solo: "Include rewatches", group: "Include rewatches" },
  { value: "only", solo: "Only rewatches", group: "Only group rewatches" },
];

const field =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700";

/**
 * The "Pick for me" button with the optional advanced search panel.
 * With `groupId` it always picks for that group; with `groups` (home page)
 * it shows a "Watching with" choice.
 */
export function PickForm({
  genres,
  groupId,
  groups = [],
}: {
  genres: GenreOption[];
  groupId?: string;
  groups?: { id: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState<PickFormState, FormData>(pickForMe, {});
  const [watchingWith, setWatchingWith] = useState("");
  const [watchlist, setWatchlist] = useState<WatchlistMode | "">("");
  const [seen, setSeen] = useState<SeenMode | "">("");
  const thisYear = new Date().getFullYear();
  const forGroup = Boolean(groupId || watchingWith);
  // Switching back to "Just me" turns group-only choices into their solo match.
  const watchlistValue = !forGroup && watchlist === "everyone" ? "only" : watchlist;
  const seenValue = !forGroup && seen === "some_new" ? "" : seen;

  return (
    <form action={formAction} className="flex flex-col gap-6">
      {groupId && <input type="hidden" name="groupId" value={groupId} />}
      <PickButton pending={pending} label={forGroup ? "🎲 Pick for the group" : "🎲 Pick for me"} />

      {!groupId && groups.length > 0 && (
        <label className="flex items-center justify-center gap-2 text-sm">
          Watching with
          <select
            name="groupId"
            value={watchingWith}
            onChange={(e) => setWatchingWith(e.target.value)}
            className={field}
          >
            <option value="">Just me</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <details className="group rounded-lg border border-zinc-200 dark:border-zinc-800">
        <summary className="cursor-pointer select-none px-4 py-3 text-sm font-medium">
          Advanced search
        </summary>
        <div className="grid gap-4 border-t border-zinc-200 p-4 text-sm sm:grid-cols-2 dark:border-zinc-800">
          <label className="flex flex-col gap-1 sm:col-span-2">
            Mood or prompt
            <input
              name="prompt"
              maxLength={300}
              placeholder="something funny and short"
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1">
            Genre
            <select name="genreId" defaultValue="" className={field}>
              <option value="">Any</option>
              {genres.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Max runtime
            <select name="maxRuntime" defaultValue="" className={field}>
              <option value="">Any</option>
              {RUNTIMES.map((m) => (
                <option key={m} value={m}>
                  {formatRuntime(m)}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1">Release years</legend>
            <div className="flex items-center gap-2">
              <input
                name="minYear"
                type="number"
                min={1900}
                max={thisYear}
                placeholder="1900"
                aria-label="From year"
                className={`${field} w-full`}
              />
              <span>–</span>
              <input
                name="maxYear"
                type="number"
                min={1900}
                max={thisYear + 1}
                placeholder={String(thisYear)}
                aria-label="To year"
                className={`${field} w-full`}
              />
            </div>
          </fieldset>
          <label className="flex flex-col gap-1">
            Pick from
            <select
              name="watchlist"
              value={watchlistValue}
              onChange={(e) => setWatchlist(e.target.value as WatchlistMode | "")}
              className={field}
            >
              {WATCHLIST_OPTIONS.filter((o) => (forGroup ? o.group : o.solo)).map((o) => (
                <option key={o.value} value={o.value}>
                  {forGroup ? o.group : o.solo}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Already seen
            <select
              name="seen"
              value={seenValue}
              onChange={(e) => setSeen(e.target.value as SeenMode | "")}
              className={field}
            >
              {SEEN_OPTIONS.filter((o) => (forGroup ? o.group : o.solo)).map((o) => (
                <option key={o.value} value={o.value}>
                  {forGroup ? o.group : o.solo}
                </option>
              ))}
            </select>
            {seenValue === "include" || seenValue === "only" ? (
              <span className="text-xs text-zinc-500">
                Rewatches are movies {forGroup ? "everyone who's seen them" : "you"} rated 4★+ or
                marked Seen it.
              </span>
            ) : null}
          </label>
          <label className="flex flex-col gap-1">
            Age rating
            <select name="maxCertification" defaultValue="" className={field}>
              <option value="">Any</option>
              {CERTIFICATIONS.map((c) => (
                <option key={c} value={c}>
                  {c === "G" ? "G only" : `Up to ${c}`}
                </option>
              ))}
            </select>
          </label>
        </div>
      </details>

      <ErrorMessage error={state.error} pending={pending} />
    </form>
  );
}

/** "Try again" on the results page: same filters and prompt, minus these picks. */
export function TryAgainForm({
  filters,
  prompt,
  exclude,
  groupId,
}: {
  filters: PickFilters;
  prompt: string | null;
  exclude: number[];
  groupId: string | null;
}) {
  const [state, formAction, pending] = useActionState<PickFormState, FormData>(pickForMe, {});
  return (
    <form action={formAction} className="flex flex-col items-center gap-3">
      {groupId && <input type="hidden" name="groupId" value={groupId} />}
      {Object.entries(filters).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={String(value)} />
      ))}
      {prompt && <input type="hidden" name="prompt" value={prompt} />}
      <input type="hidden" name="exclude" value={exclude.join(",")} />
      <PickButton pending={pending} label="🔄 Try again" />
      <ErrorMessage error={state.error} pending={pending} />
    </form>
  );
}

function PickButton({ pending, label }: { pending: boolean; label: string }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="self-center rounded-full bg-foreground px-8 py-3 text-lg font-medium text-background disabled:opacity-60"
    >
      {pending ? "Picking… (a few seconds)" : label}
    </button>
  );
}

function ErrorMessage({ error, pending }: { error?: string; pending: boolean }) {
  if (!error || pending) return null;
  return (
    <p role="alert" className="text-center text-sm text-red-600">
      {error}
    </p>
  );
}
