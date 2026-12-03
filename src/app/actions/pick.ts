"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { parsePickForm, pickMovies } from "@/lib/pick";
import { createClient } from "@/lib/supabase/server";

export type PickFormState = { error?: string };

/** "Pick for me": score candidates, ask OpenAI, save, then show /picks/[id]. */
export async function pickForMe(
  _prev: PickFormState,
  formData: FormData,
): Promise<PickFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const supabase = await createClient();
  const { count } = await supabase
    .from("user_services")
    .select("service_id", { count: "exact", head: true })
    .eq("user_id", user.id);
  if (!count) return { error: "Choose your streaming services first (on your account page)." };

  const result = await pickMovies(user.id, parsePickForm(formData));
  if (!result.ok) return { error: result.error };
  redirect(`/picks/${result.requestId}`);
}
