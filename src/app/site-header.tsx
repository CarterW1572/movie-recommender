import Link from "next/link";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { logOut } from "@/app/auth/actions";
import { NavLink } from "./nav-link";

const PAGES = [
  { href: "/watchlist", label: "Watchlist" },
  { href: "/groups", label: "Groups" },
  // History (/history) is hidden for now; the page still works if linked again.
  { href: "/rate", label: "Rate" },
];

/**
 * One row on wider screens. On phones the page links move to a second,
 * full-width row so nothing gets cut off.
 */
export function SiteHeader() {
  return (
    <header className="border-b border-zinc-200 dark:border-zinc-800">
      <nav className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" className="whitespace-nowrap font-semibold">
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
    <>
      <div className="flex min-w-0 items-center gap-4 text-sm sm:order-last">
        <NavLink href="/me" className="max-w-36 truncate">
          {user.username}
        </NavLink>
        <form action={logOut}>
          <button type="submit" className="whitespace-nowrap text-zinc-500 hover:underline">
            Log out
          </button>
        </form>
      </div>
      <div className="flex w-full justify-between text-sm sm:ml-auto sm:w-auto sm:justify-start sm:gap-4">
        {PAGES.map((p) => (
          <NavLink key={p.href} href={p.href}>
            {p.label}
          </NavLink>
        ))}
      </div>
    </>
  );
}
