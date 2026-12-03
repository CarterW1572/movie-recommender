"use client";

import { useActionState } from "react";
import { pickForMe, type PickFormState } from "@/app/actions/pick";
import { formatRuntime } from "@/lib/format";
import type { GenreOption } from "@/lib/movies";
import type { PickFilters } from "@/lib/pick";

const RUNTIMES = [90, 105, 120, 150];
const CERTIFICATIONS = ["G", "PG", "PG-13", "R"];

const field =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700";

/** The "Pick for me" button with the optional advanced search panel. */
export function PickForm({ genres }: { genres: GenreOption[] }) {
  const [state, formAction, pending] = useActionState<PickFormState, FormData>(pickForMe, {});
  const thisYear = new Date().getFullYear();

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <PickButton pending={pending} label="🎲 Pick for me" />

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
}: {
  filters: PickFilters;
  prompt: string | null;
  exclude: number[];
}) {
  const [state, formAction, pending] = useActionState<PickFormState, FormData>(pickForMe, {});
  return (
    <form action={formAction} className="flex flex-col items-center gap-3">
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
