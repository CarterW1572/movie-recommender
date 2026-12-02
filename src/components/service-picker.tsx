"use client";

import Image from "next/image";
import { useActionState } from "react";
import { saveServices, type ServicesFormState } from "@/app/actions/movies";
import type { ServiceOption } from "@/lib/movies";

export function ServicePicker({
  services,
  selected,
  next,
  submitLabel,
}: {
  services: ServiceOption[];
  selected: number[];
  /** "rate" continues onboarding; "stay" saves in place. */
  next: "rate" | "stay";
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState<ServicesFormState, FormData>(
    saveServices,
    {},
  );

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <input type="hidden" name="next" value={next} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {services.map((s) => (
          <label
            key={s.id}
            className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-zinc-200 p-3 text-center text-sm has-[:checked]:border-foreground has-[:checked]:bg-zinc-100 dark:border-zinc-800 dark:has-[:checked]:bg-zinc-900"
          >
            <input
              type="checkbox"
              name="service"
              value={s.id}
              defaultChecked={selected.includes(s.id)}
              className="sr-only"
            />
            {s.logoPath ? (
              <Image
                src={`https://image.tmdb.org/t/p/w92${s.logoPath}`}
                alt=""
                width={48}
                height={48}
                unoptimized
                className="rounded-lg"
              />
            ) : (
              <span className="h-12 w-12 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
            )}
            {s.name}
          </label>
        ))}
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-foreground px-4 py-2 font-medium text-background disabled:opacity-60"
        >
          {pending ? "Saving…" : submitLabel}
        </button>
        {state.saved && !pending && <span className="text-sm text-emerald-600">Saved</span>}
      </div>
    </form>
  );
}
