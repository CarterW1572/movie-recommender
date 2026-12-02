import type { Metadata } from "next";
import { Suspense } from "react";
import { ServicePicker } from "@/components/service-picker";
import { requireUser } from "@/lib/auth";
import { getMyServiceIds, getServiceOptions } from "@/lib/movies";

export const metadata: Metadata = { title: "Your services · MoviePicker" };

export default function OnboardingServicesPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-12">
      <header className="flex flex-col gap-2">
        <p className="text-sm text-zinc-500">Step 1 of 2</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          Which streaming services do you have?
        </h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          We&apos;ll only recommend movies you can watch on these.
        </p>
      </header>
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Picker />
      </Suspense>
    </main>
  );
}

async function Picker() {
  const user = await requireUser();
  const [services, selected] = await Promise.all([
    getServiceOptions(),
    getMyServiceIds(user.id),
  ]);
  return (
    <ServicePicker services={services} selected={selected} next="rate" submitLabel="Next" />
  );
}
