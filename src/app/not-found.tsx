import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <p className="text-5xl">🎞️</p>
      <h1 className="text-2xl font-semibold">We couldn&apos;t find that page</h1>
      <p className="text-zinc-600 dark:text-zinc-400">
        It may have been deleted, or the link might be wrong.
      </p>
      <Link href="/" className="rounded-full bg-foreground px-6 py-3 font-medium text-background">
        Back to home
      </Link>
    </main>
  );
}
