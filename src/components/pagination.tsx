import Link from "next/link";

/** Reads `?page=` as a whole number from 1 up; anything else is page 1. */
export function parsePage(value: string | string[] | undefined): number {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(n) && n > 1 ? Math.min(n, 10_000) : 1;
}

/**
 * "← Newer   Page 2 of 5   Older →". Hidden when everything fits on one page.
 * `href(page)` builds the link for a page, keeping any other query params.
 */
export function Pagination({
  page,
  totalPages,
  href,
  prevLabel = "← Previous",
  nextLabel = "Next →",
}: {
  page: number;
  totalPages: number;
  href: (page: number) => string;
  prevLabel?: string;
  nextLabel?: string;
}) {
  if (totalPages <= 1) return null;
  const link = "rounded-md border border-zinc-300 px-3 py-1.5 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900";
  const off = "rounded-md border border-zinc-200 px-3 py-1.5 text-zinc-400 dark:border-zinc-800 dark:text-zinc-600";

  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-4 text-sm">
      {page > 1 ? (
        <Link href={href(page - 1)} className={link}>
          {prevLabel}
        </Link>
      ) : (
        <span className={off} aria-hidden>
          {prevLabel}
        </span>
      )}
      <span className="text-zinc-500" aria-current="page">
        Page {page} of {totalPages}
      </span>
      {page < totalPages ? (
        <Link href={href(page + 1)} className={link}>
          {nextLabel}
        </Link>
      ) : (
        <span className={off} aria-hidden>
          {nextLabel}
        </span>
      )}
    </nav>
  );
}
