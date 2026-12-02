"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type AuthFormState = {
  error?: string;
  message?: string;
  email?: string;
  username?: string;
};

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;

function field(formData: FormData, name: string) {
  return String(formData.get(name) ?? "").trim();
}

export async function signUp(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = field(formData, "email");
  const username = field(formData, "username");
  const password = String(formData.get("password") ?? "");
  const keep = { email, username };

  if (!email) return { ...keep, error: "Enter your email." };
  if (!USERNAME_RE.test(username)) {
    return {
      ...keep,
      error: "Usernames are 3–20 characters: letters, numbers and underscores.",
    };
  }
  if (password.length < 8) {
    return { ...keep, error: "Passwords need at least 8 characters." };
  }

  const origin = (await headers()).get("origin") ?? "";
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { username },
      emailRedirectTo: `${origin}/auth/confirm`,
    },
  });

  if (error) {
    // The profile trigger rejects duplicate usernames; Supabase reports that
    // as a generic database error.
    if (/database error saving new user/i.test(error.message)) {
      return { ...keep, error: "That username is already taken." };
    }
    return { ...keep, error: error.message };
  }

  // With email confirmation off, the user is logged in right away.
  if (data.session) redirect("/onboarding");

  return {
    ...keep,
    message: `Check ${email} for a link to confirm your account.`,
  };
}

export async function logIn(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = field(formData, "email");
  const password = String(formData.get("password") ?? "");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    if (/email not confirmed/i.test(error.message)) {
      return { email, error: "Confirm your email first — check your inbox." };
    }
    return { email, error: "Wrong email or password." };
  }

  // Users who never picked their services haven't finished onboarding.
  const { count } = await supabase
    .from("user_services")
    .select("service_id", { count: "exact", head: true })
    .eq("user_id", data.user.id);
  redirect(count ? "/" : "/onboarding");
}

export async function logOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
