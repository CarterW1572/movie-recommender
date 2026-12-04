"use client"; // Error boundaries must be Client Components.

import Link from "next/link";
import { useEffect } from "react";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <p className="text-5xl">🍿</p>
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-zinc-600 dark:text-zinc-400">
        This is probably a hiccup on our side. Try again in a moment.
      </p>
      <div className="flex gap-4">
        <button
          type="button"
          onClick={() => retry()}
          className="rounded-full bg-foreground px-6 py-3 font-medium text-background"
        >
          Try again
        </button>
        <Link href="/" className="rounded-full border border-zinc-300 px-6 py-3 dark:border-zinc-700">
          Home
        </Link>
      </div>
    </main>
  );
}
