"use client";

import Link from "next/link";
import { useActionState } from "react";
import { logIn, signUp, type AuthFormState } from "./actions";

const inputClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 outline-none focus:border-zinc-500 dark:border-zinc-700";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const isSignup = mode === "signup";
  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(
    isSignup ? signUp : logIn,
    {},
  );

  if (state.message) {
    return (
      <p className="rounded-md border border-emerald-300 bg-emerald-50 p-4 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
        {state.message}
      </p>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">
        Email
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          defaultValue={state.email}
          className={inputClass}
        />
      </label>

      {isSignup && (
        <label className="flex flex-col gap-1 text-sm">
          Username
          <input
            name="username"
            required
            minLength={3}
            maxLength={20}
            pattern="[A-Za-z0-9_]+"
            title="Letters, numbers and underscores"
            autoComplete="username"
            defaultValue={state.username}
            className={inputClass}
          />
          <span className="text-xs text-zinc-500">
            3–20 letters, numbers or underscores. Friends use this to add you to groups.
          </span>
        </label>
      )}

      <label className="flex flex-col gap-1 text-sm">
        Password
        <input
          name="password"
          type="password"
          required
          minLength={isSignup ? 8 : undefined}
          autoComplete={isSignup ? "new-password" : "current-password"}
          className={inputClass}
        />
      </label>

      {state.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-foreground px-4 py-2 font-medium text-background disabled:opacity-60"
      >
        {pending ? "One moment…" : isSignup ? "Create account" : "Log in"}
      </button>

      <p className="text-center text-sm text-zinc-500">
        {isSignup ? (
          <>
            Already have an account? <Link href="/login" className="underline">Log in</Link>
          </>
        ) : (
          <>
            New here? <Link href="/signup" className="underline">Create an account</Link>
          </>
        )}
      </p>
    </form>
  );
}
