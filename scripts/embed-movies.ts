/**
 * Create OpenAI embeddings for catalog movies that don't have one yet.
 *   npm run embed
 * (`npm run sync` also does this at the end.)
 */
import { embedMissingMovies } from "@/lib/embeddings";

embedMissingMovies({ log: (message) => console.log(message) })
  .then((result) => {
    console.log("\nDone:", result);
  })
  .catch((err) => {
    console.error("Embedding failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
