# movie-recommender

Pick something to watch on *your* streaming services in under a minute.

**Live site:** https://movie-recommender-mu-swart.vercel.app/

- [Initial design](docs/initial_design.md)
- [Log](log.md)

## Local setup

Requires Node 20+.

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in the Supabase, TMDB and OpenAI values.
3. `npm run dev` and open http://localhost:3000. The home page shows whether each service is connected (also available as JSON at `/api/health`).

Stack: Next.js (App Router, TypeScript, Tailwind) on Vercel, Supabase (Postgres + Auth), TMDB, OpenAI.
