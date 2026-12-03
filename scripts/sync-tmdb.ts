/**
 * Fill the movie catalog from TMDB.
 *   npm run sync                 # full run: 15 pages (~300 movies) per service
 *   npm run sync -- --pages 2    # quick test run; keeps existing availability rows
 * Then embeds any movies that don't have an embedding yet.
 */
import { embedMissingMovies } from "@/lib/embeddings";
import { syncCatalog } from "@/lib/tmdb/sync";

const pagesArg = process.argv.indexOf("--pages");
const pagesPerService = pagesArg > 0 ? Number(process.argv[pagesArg + 1]) : undefined;

if (pagesPerService !== undefined && !(pagesPerService >= 1 && pagesPerService <= 500)) {
  console.error("--pages must be a number from 1 to 500");
  process.exit(1);
}

syncCatalog({
  pagesPerService,
  removeStale: pagesPerService === undefined,
  log: (message) => console.log(message),
})
  .then(async (result) => {
    console.log("\nCatalog done:", result);
    console.log("\nEmbedding new movies...");
    console.log("Embeddings done:", await embedMissingMovies({ log: console.log }));
  })
  .catch((err) => {
    console.error("Sync failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
