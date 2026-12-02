import { Suspense } from "react";
import { connection } from "next/server";
import { runHealthChecks } from "@/lib/health";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-10 px-6 py-24">
      <header className="flex flex-col gap-3">
        <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">
          🎬 MoviePicker
        </p>
        <h1 className="text-4xl font-semibold tracking-tight">
          What should I watch tonight?
        </h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          Pick something to watch on <em>your</em> streaming services in under a
          minute. Coming soon.
        </p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-zinc-500">System status</h2>
        <Suspense fallback={<p className="text-sm text-zinc-500">Checking…</p>}>
          <Status />
        </Suspense>
      </section>
    </main>
  );
}

async function Status() {
  await connection();
  const checks = await runHealthChecks();

  return (
    <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {checks.map((c) => (
        <li key={c.name} className="flex items-center justify-between px-4 py-3">
          <span>{c.name}</span>
          <span
            className={`text-sm ${c.ok ? "text-emerald-600" : "text-red-600"}`}
          >
            {c.ok ? "✓" : "✗"} {c.detail}
          </span>
        </li>
      ))}
    </ul>
  );
}
