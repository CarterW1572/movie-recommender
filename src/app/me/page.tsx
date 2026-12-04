import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ServicePicker } from "@/components/service-picker";
import { requireUser } from "@/lib/auth";
import { countMyRatings, getMyServiceIds, getServiceOptions } from "@/lib/movies";

export const metadata: Metadata = { title: "Me · MoviePicker" };

export default function MePage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-10 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Your account</h1>
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Account />
      </Suspense>
    </main>
  );
}

async function Account() {
  const user = await requireUser(); // logged-out visitors go to /login
  const [services, selected, ratingCount] = await Promise.all([
    getServiceOptions(),
    getMyServiceIds(user.id),
    countMyRatings(user.id),
  ]);

  return (
    <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        <dt className="text-zinc-500">Username</dt>
        <dd>{user.username}</dd>
        <dt className="text-zinc-500">Email</dt>
        <dd>{user.email}</dd>
        <dt className="text-zinc-500">Ratings</dt>
        <dd>
          {ratingCount}{" "}
          <Link href="/rate" className="text-sm text-zinc-500 underline">
            Rate more or edit
          </Link>
        </dd>
      </dl>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Your streaming services</h2>
        <ServicePicker services={services} selected={selected} next="stay" submitLabel="Save" />
      </section>
    </>
  );
}
