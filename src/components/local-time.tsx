"use client";

/** A timestamp shown in the viewer's own time zone, e.g. "Dec 3, 4:15 PM". */
export function LocalTime({ iso, className }: { iso: string; className?: string }) {
  const text = new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  // The server renders in its own time zone; the browser corrects it.
  return (
    <time dateTime={iso} className={className} suppressHydrationWarning>
      {text}
    </time>
  );
}
