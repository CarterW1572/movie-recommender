import type { Metadata } from "next";
import { AuthForm } from "@/app/auth/auth-form";

export const metadata: Metadata = { title: "Sign up · MoviePicker" };

export default function SignupPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
      <AuthForm mode="signup" />
    </main>
  );
}
