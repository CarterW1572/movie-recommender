import type { PickFilters, SeenMode, WatchlistMode } from "@/lib/pick";

const WATCHLIST_LABELS: Record<WatchlistMode, string> = {
  prefer: "watchlist first",
  only: "from watchlist",
  everyone: "on everyone's watchlist",
};

const SEEN_LABELS: Record<SeenMode, string> = {
  some_new: "new to someone",
  include: "rewatches OK",
  only: "rewatches only",
};

/** 112 → "1h 52m", 120 → "2h", 45 → "45m" */
export function formatRuntime(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
}

/** "“something funny” · Comedy · under 2h · 2000–now · up to PG-13", or null if nothing was asked. */
export function describeRequest(
  prompt: string | null,
  f: PickFilters,
  genreName?: string | null,
): string | null {
  const parts = [
    prompt && `“${prompt}”`,
    genreName,
    f.maxRuntime && `under ${formatRuntime(f.maxRuntime)}`,
    (f.minYear || f.maxYear) && `${f.minYear ?? "any"}–${f.maxYear ?? "now"}`,
    f.maxCertification && (f.maxCertification === "G" ? "rated G" : `up to ${f.maxCertification}`),
    f.watchlist && WATCHLIST_LABELS[f.watchlist],
    f.seen && SEEN_LABELS[f.seen],
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}
