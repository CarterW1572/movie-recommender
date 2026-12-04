import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AddPeopleForms, GroupSettings, MemberList } from "@/components/group-editor";
import { PickForm } from "@/components/pick-form";
import { requireUser } from "@/lib/auth";
import { getGroup, MAX_MEMBERS } from "@/lib/groups";
import { getGenres } from "@/lib/movies";

export const metadata: Metadata = { title: "Group · MoviePicker" };

export default function GroupPage({ params }: PageProps<"/groups/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-10 px-6 py-12">
      <Suspense fallback={<p className="text-zinc-500">Loading the group…</p>}>
        <GroupDetails params={params} />
      </Suspense>
    </main>
  );
}

async function GroupDetails({ params }: { params: PageProps<"/groups/[id]">["params"] }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  const [group, genres] = await Promise.all([getGroup(user.id, id), getGenres()]);
  if (!group) notFound();

  const full = group.members.length >= MAX_MEMBERS;

  return (
    <>
      <header className="flex flex-col gap-1">
        <Link href="/groups" className="text-sm text-zinc-500 hover:underline">
          ← Groups
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{group.name}</h1>
      </header>

      <section className="flex flex-col gap-4">
        <PickForm genres={genres} groupId={group.id} />
        {group.members.length < 2 && (
          <p className="text-center text-sm text-zinc-500">Add someone below to pick for the group.</p>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">
          Who&apos;s watching{" "}
          <span className="text-sm font-normal text-zinc-500">
            ({group.members.length} of {MAX_MEMBERS})
          </span>
        </h2>
        <MemberList members={group.members} />
        <AddPeopleForms groupId={group.id} full={full} />
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Settings</h2>
        <GroupSettings groupId={group.id} requireAll={group.requireAllServices} />
      </section>
    </>
  );
}
