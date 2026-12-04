import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CreateGroupForm } from "@/components/group-editor";
import { requireUser } from "@/lib/auth";
import { getMyGroups } from "@/lib/groups";

export const metadata: Metadata = { title: "Groups · MoviePicker" };

export default function GroupsPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Groups</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Watching with friends? Make a group and get a pick that works for everyone.
        </p>
      </header>
      <Suspense fallback={<p className="text-zinc-500">Loading your groups…</p>}>
        <Groups />
      </Suspense>
    </main>
  );
}

async function Groups() {
  const user = await requireUser();
  const groups = await getMyGroups(user.id);

  return (
    <>
      <CreateGroupForm />
      {groups.length > 0 && (
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {groups.map((g) => (
            <li key={g.id}>
              <Link
                href={`/groups/${g.id}`}
                className="flex items-center justify-between px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900"
              >
                <span>{g.name}</span>
                <span className="text-sm text-zinc-500">
                  {g.memberCount} {g.memberCount === 1 ? "person" : "people"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
