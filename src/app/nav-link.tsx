"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** A header link that's bold (and marked aria-current) on its own page and sub-pages. */
export function NavLink({
  href,
  className = "",
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`hover:underline ${active ? "font-semibold" : ""} ${className}`}
    >
      {children}
    </Link>
  );
}
