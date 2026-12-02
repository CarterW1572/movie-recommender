import Image from "next/image";

/**
 * TMDB poster. TMDB already serves resized images, so we skip Next's image
 * optimizer (which also has a monthly quota on Vercel's free plan).
 */
export function Poster({
  path,
  title,
  className = "",
}: {
  path: string | null;
  title: string;
  className?: string;
}) {
  if (!path) {
    return (
      <div
        className={`flex aspect-[2/3] items-center justify-center rounded-md bg-zinc-200 p-2 text-center text-xs text-zinc-500 dark:bg-zinc-800 ${className}`}
      >
        {title}
      </div>
    );
  }
  return (
    <Image
      src={`https://image.tmdb.org/t/p/w342${path}`}
      alt={`${title} poster`}
      width={342}
      height={513}
      unoptimized
      className={`aspect-[2/3] h-auto w-full rounded-md object-cover ${className}`}
    />
  );
}
