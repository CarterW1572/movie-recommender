import { MovieActions } from "@/components/movie-actions";
import { Poster } from "@/components/poster";
import { formatRuntime } from "@/lib/format";
import type { UserMovie } from "@/lib/history";

/** A movie row: poster, details, where it streams, optional "why", and actions. */
export function MovieCard({ movie, why }: { movie: UserMovie; why?: string }) {
  const details = [
    movie.runtime && formatRuntime(movie.runtime),
    movie.certification,
    movie.genres.slice(0, 3).join(", "),
  ].filter(Boolean);

  return (
    <li className="flex gap-4 py-6 first:pt-0">
      <div className="w-24 shrink-0 sm:w-32">
        <Poster path={movie.posterPath} title={movie.title} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h2 className="text-lg font-semibold leading-tight">
          {movie.title}
          {movie.year && <span className="font-normal text-zinc-500"> ({movie.year})</span>}
        </h2>
        {details.length > 0 && <p className="text-sm text-zinc-500">{details.join(" · ")}</p>}
        <p className="text-sm">
          {movie.services.length > 0
            ? `📺 On ${movie.services.join(", ")}`
            : "Not on your services right now"}
        </p>
        {why && (
          <p className="text-zinc-700 dark:text-zinc-300">
            <span className="font-medium">Why: </span>
            {why}
          </p>
        )}
        <div className="mt-1 flex flex-col gap-2">
          <a
            href={`https://www.themoviedb.org/movie/${movie.id}/watch?locale=US`}
            target="_blank"
            rel="noopener noreferrer"
            className="self-start text-sm underline"
          >
            ▶ Where to watch
          </a>
          <MovieActions
            movieId={movie.id}
            title={movie.title}
            initial={{
              watchlisted: movie.watchlisted,
              dismissed: movie.dismissed,
              rating: movie.rating,
            }}
          />
        </div>
      </div>
    </li>
  );
}
