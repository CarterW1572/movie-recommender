import Link from "next/link";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { logOut } from "@/app/auth/actions";

export function SiteHeader() {
  return (
    <header className="border-b border-zinc-200 dark:border-zinc-800">
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-6 py-3">
        <Link href="/" className="font-semibold">
          🎬 MoviePicker
        </Link>
        {/* Reads the login cookie, so it streams in after the static shell. */}
        <Suspense fallback={<span className="h-5 w-24" />}>
          <UserMenu />
        </Suspense>
      </nav>
    </header>
  );
}

async function UserMenu() {
  const user = await getCurrentUser();

  if (!user) {
    return (
      <div className="flex items-center gap-4 text-sm">
        <Link href="/login" className="hover:underline">
          Log in
        </Link>
        <Link
          href="/signup"
          className="rounded-md bg-foreground px-3 py-1.5 font-medium text-background"
        >
          Sign up
        </Link>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-4 text-sm">
      <Link href="/watchlist" className="hover:underline">
        Watchlist
      </Link>
      <Link href="/groups" className="hover:underline">
        Groups
      </Link>
      <Link href="/history" className="hover:underline">
        History
      </Link>
      <Link href="/rate" className="hover:underline">
        Rate
      </Link>
      <Link href="/me" className="hover:underline">
        {user.username}
      </Link>
      <form action={logOut}>
        <button type="submit" className="text-zinc-500 hover:underline">
          Log out
        </button>
      </form>
    </div>
  );
}
