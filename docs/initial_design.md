# Movie Recommender: Initial Design

## Summary

**The problem:** People spend more time scrolling through Netflix, Hulu, Disney+ and the rest than actually watching something.

**The idea:** You tell the app which streaming services you have and rate movies you've seen. When you want to watch something, you press one button and get **1–3 movies you can watch right now on your services**, each with a short explanation of why it was picked. You can also get a pick for a **group** of people watching together.

### Goals
- Get a user from "what should I watch?" to a decision in under a minute.
- Only recommend movies that are on the user's own streaming services.
- Recommendations improve as the user rates more movies and marks movies "not interested" or "seen".
- Learn Next.js, Supabase/PostgreSQL, external APIs (TMDB), vector embeddings (pgvector) and LLM integration (OpenAI) by building a real, deployed app anyone can sign up for.

### Features
| Feature | Description |
| --- | --- |
| Accounts | Sign up and log in (Supabase Auth). Each user's profile, services and ratings are saved. |
| Streaming services | Pick the services you subscribe to (Netflix, Hulu, Max, Disney+, Prime Video, etc.). |
| Rate movies | Search for movies and rate them. New users rate a handful of movies during onboarding. |
| "Pick for me" | One button gives 1–3 recommendations based on your saved profile. |
| Advanced search | Optional filters: mood or free-text prompt, genre, max runtime, release years, age rating (G/PG/PG-13/R), who you're watching with. |
| "Why this pick" | Each recommendation includes a short explanation written by the LLM. |
| Watchlist | Save a recommendation for later. |
| Not interested / Seen it | Hide a movie so it is never recommended again. |
| Recommendation history | See past recommendations and what you asked for. |
| Group mode | Add friends by username, or as guests who list a few movies they like, and get a pick that works for everyone. |

### How it works

```mermaid
flowchart LR
    A[Sign up] --> B[Choose your<br/>streaming services]
    B --> C[Rate a few<br/>movies you know]
    C --> D{{"Pick for me"<br/>optional filters / group}}
    D --> E[Database scores movies<br/>rules + embeddings + similar users<br/>keeps top ~40]
    E --> F[OpenAI picks 1-3<br/>and explains why]
    F --> G[Watch it, save to<br/>watchlist, or skip]
    G -- ratings & 'not interested'<br/>improve future picks --> D
```

The recommendation step is a two-stage pipeline:

1. **Database narrowing (SQL):** Find movies that are
   - streaming on one of the user's services (or any group member's) in their region,
   - not already rated, marked "seen" or marked "not interested",
   - within any advanced filters (genre, runtime, years, certification).

   Each remaining movie gets a combined score from three factors:

   | Factor | How it works |
   | --- | --- |
   | **Rules-based** | How well the movie's genres match the user's ratings (the average rating the user gives each genre), plus TMDB popularity and vote average. |
   | **Embedding similarity** | Each movie has an embedding (a vector made by OpenAI's embedding model from its title, genres and overview), stored in Postgres with **pgvector**. The user's "taste vector" is the average of the embeddings of movies they rated highly. Movies closest to it (cosine similarity) score higher, so a user who loved *Inception* gets other mind-bending movies even in different genres. |
   | **Similar users** | Find users whose ratings agree with this user's on movies they've both rated. Movies those users rated highly score higher. |

   `score = w1 · rules + w2 · embedding similarity + w3 · similar users`

   The weights start as guesses and get tuned by testing. Similar users gets less weight when there isn't much overlapping rating data. The top ~40 become candidates.
2. **LLM pick (OpenAI):** The candidates (title, year, genres, short overview), a summary of the user's taste (top-rated and low-rated movies) and any free-text prompt are sent to OpenAI. The model returns structured JSON with 1–3 movie IDs and a "why" for each. The server checks that every returned ID was in the candidate list, saves the results to history and shows them.

**Group mode** uses the same pipeline:
- A movie counts as available if *any* member has the service (optionally *all* members).
- Movies any member has marked seen or not interested are excluded.
- Each member's score is calculated with all three factors. The group score favors movies nobody dislikes over movies only one person loves (for example, blending the average with the lowest member's score).
- The LLM gets each member's taste summary and explains why the pick works for each person.

---

## Initial ERD

`movies`, `genres` and `streaming_services` use TMDB's IDs as primary keys so data from TMDB can be upserted directly. `profiles.id` is the same UUID as Supabase's built-in `auth.users.id`.

```mermaid
erDiagram
    profiles ||--o{ user_services : "subscribes to"
    streaming_services ||--o{ user_services : ""
    profiles ||--o{ ratings : "rates"
    movies ||--o{ ratings : ""
    profiles ||--o{ watchlist : "saves"
    movies ||--o{ watchlist : ""
    profiles ||--o{ dismissed_movies : "hides"
    movies ||--o{ dismissed_movies : ""
    movies ||--o| movie_embeddings : "has"
    movies ||--o{ movie_genres : ""
    genres ||--o{ movie_genres : ""
    movies ||--o{ movie_availability : "streams on"
    streaming_services ||--o{ movie_availability : ""
    profiles ||--o{ recommendation_requests : "asks"
    groups |o--o{ recommendation_requests : "asks as group"
    recommendation_requests ||--|{ recommendations : "returns"
    movies ||--o{ recommendations : ""
    profiles ||--o{ groups : "owns"
    groups ||--|{ group_members : "has"
    profiles |o--o{ group_members : "is"
    group_members ||--o{ guest_likes : "likes"
    movies ||--o{ guest_likes : ""

    profiles {
        uuid id PK "= auth.users.id"
        text username UK
        text region "e.g. US"
        timestamptz created_at
    }
    streaming_services {
        int id PK "TMDB provider_id"
        text name
        text logo_path
    }
    user_services {
        uuid user_id PK, FK
        int service_id PK, FK
    }
    movies {
        int id PK "TMDB movie id"
        text title
        text overview
        date release_date
        int runtime
        text certification "G, PG, PG-13, R"
        text poster_path
        numeric vote_average
        numeric popularity
        timestamptz synced_at
    }
    movie_embeddings {
        int movie_id PK, FK
        vector embedding "pgvector, 1536 dims"
        text model "embedding model used"
        timestamptz created_at
    }
    genres {
        int id PK "TMDB genre id"
        text name
    }
    movie_genres {
        int movie_id PK, FK
        int genre_id PK, FK
    }
    movie_availability {
        int movie_id PK, FK
        int service_id PK, FK
        text region PK
        timestamptz synced_at
    }
    ratings {
        uuid user_id PK, FK
        int movie_id PK, FK
        int rating "1-5 stars"
        timestamptz rated_at
    }
    watchlist {
        uuid user_id PK, FK
        int movie_id PK, FK
        timestamptz added_at
    }
    dismissed_movies {
        uuid user_id PK, FK
        int movie_id PK, FK
        text reason "not_interested | seen"
        timestamptz dismissed_at
    }
    recommendation_requests {
        uuid id PK
        uuid user_id FK
        uuid group_id FK "null for solo"
        jsonb filters "genre, runtime, years, cert..."
        text prompt "optional free text"
        timestamptz created_at
    }
    recommendations {
        uuid id PK
        uuid request_id FK
        int movie_id FK
        int rank
        text explanation "LLM 'why'"
    }
    groups {
        uuid id PK
        uuid owner_id FK
        text name
        boolean require_all_services
        timestamptz created_at
    }
    group_members {
        uuid id PK
        uuid group_id FK
        uuid user_id FK "null for guests"
        text guest_name "null for users"
    }
    guest_likes {
        uuid member_id PK, FK
        int movie_id PK, FK
    }
```

---

## System Design

```mermaid
flowchart LR
    U([User's browser])

    subgraph Vercel
        FE[Next.js frontend<br/>React + TypeScript]
        API[Next.js server<br/>route handlers / server actions]
        CRON[Vercel Cron<br/>nightly TMDB sync]
    end

    subgraph Supabase
        AUTH[Supabase Auth]
        DB[(PostgreSQL<br/>+ pgvector<br/>+ row-level security)]
    end

    TMDB[[TMDB API<br/>movies, genres,<br/>watch providers]]
    OAI[[OpenAI API]]

    U <--> FE
    FE <--> API
    FE <-- sign up / log in --> AUTH
    API <-- read/write ratings, profile,<br/>watchlist, history, groups --> DB
    API -- candidate scoring query<br/>rules + vector similarity + similar users --> DB
    API -- candidates + taste summary --> OAI
    OAI -- 1-3 picks + why (JSON) --> API
    CRON -- title + genres + overview<br/>of new movies --> OAI
    OAI -- embeddings --> CRON
    CRON -- store embeddings --> DB
    API -- movie search --> TMDB
    CRON -- fetch popular / discover<br/>+ watch providers --> TMDB
    CRON -- upsert movies,<br/>availability --> DB
```

| Technology | Role |
| --- | --- |
| **Next.js + TypeScript** (on **Vercel**) | Website UI and server code. API keys for TMDB and OpenAI stay on the server. |
| **Supabase** | Hosted PostgreSQL database plus user accounts and login. Row-level security means users can only read and write their own ratings, lists and history. The **pgvector** extension stores movie embeddings and runs fast nearest-neighbor searches (HNSW index). |
| **TMDB API** | Movie details, posters, genres and "where to watch" streaming data (provided by JustWatch). A nightly job caches popular and available movies in Postgres so recommendations come from fast SQL queries instead of many API calls. Movie search calls TMDB live and saves any movie a user rates. |
| **OpenAI API** | Two uses: (1) the **embeddings** model turns each movie's title, genres and overview into a vector during the nightly sync, generated only once per movie; (2) a chat model picks the final 1–3 movies from the candidate list and writes the "why", using structured JSON output so responses are easy to validate. |

> TMDB and JustWatch require attribution, so the site footer will credit both.

---

## Rough UX Sketches

**Home / Pick for me**
```
+--------------------------------------------------+
|  🎬 MoviePicker          Watchlist  History  Me  |
+--------------------------------------------------+
|                                                  |
|        What should I watch tonight?              |
|                                                  |
|            [  🎲 Pick for me  ]                  |
|                                                  |
|  Watching with:  (•) Just me  ( ) Group: [v]     |
|                                                  |
|  ▸ Advanced search                               |
|    Mood / prompt: [something funny & short    ]  |
|    Genre: [Any v]  Max runtime: [120 min v]      |
|    Years: [1990]-[2026]  Rating: [≤ PG-13 v]     |
+--------------------------------------------------+
```

**Results**
```
+--------------------------------------------------+
|  Your picks                                      |
|  +--------+  Movie Title (2019) · 1h 52m · PG-13 |
|  | poster |  📺 On Netflix                        |
|  |        |  Why: You loved X and Y — this has   |
|  +--------+  the same twisty heist energy...     |
|  [ ▶ Watch ] [ + Watchlist ] [ Seen it ] [ 🚫 ]   |
|  ------------------------------------------------|
|  (pick 2) ...                                    |
|  (pick 3) ...                                    |
|                     [ 🔄 Try again ]              |
+--------------------------------------------------+
```

**Onboarding / Rate movies**
```
+--------------------------------------------------+
|  Step 1: Which services do you have?             |
|  [✓] Netflix  [✓] Hulu  [ ] Max  [✓] Disney+ ... |
|                                                  |
|  Step 2: Rate some movies you've seen            |
|  Search: [ inception                         🔍]  |
|  +------+ +------+ +------+ +------+             |
|  |poster| |poster| |poster| |poster|             |
|  ★★★★☆   ★★☆☆☆   ★★★★★   (skip)                  |
+--------------------------------------------------+
```

**Group mode**
```
+--------------------------------------------------+
|  Group: Friday Movie Night                       |
|  Members: you, @alex, @sam, Jordan (guest)       |
|  [ + Add by username ]  [ + Add guest ]          |
|  Services: (•) Anyone has it  ( ) Everyone has it|
|            [  🎲 Pick for the group  ]           |
+--------------------------------------------------+
```

---

## Daily Goals (Nov 30 – Dec 10, no Sundays)

*Revised 12/2: the deadline moved from Dec 17 to Dec 10, so the remaining work is packed into fewer, longer days.*

Target: about 3–3.5 hours per day, for 30+ hours total.

| Date | Goal |
| --- | --- |
| Mon 11/30 | Write this initial design doc. ✅ |
| Tue 12/1 | Create Next.js + TypeScript app, Supabase project and Vercel deployment ("hello world" live). Get TMDB and OpenAI API keys into env vars. ✅ |
| Wed 12/2 | Create database schema (migrations) and row-level security policies. Sign up / log in / log out working. TMDB sync script: genres, streaming services, popular movies and their US watch providers → Postgres. ✅ |
| Thu 12/3 | Profile/onboarding: choose streaming services and region. Movie search (TMDB) and star rating UI with an onboarding "rate a few movies" step. ✅ *(done early, on 12/2; region is US only for now)* |
| Fri 12/4 | Embeddings: enable pgvector, generate OpenAI embeddings for cached movies, add HNSW index, calculate a user's taste vector. Candidate scoring SQL function: service + filter + exclusion logic, then combine rules-based, embedding-similarity and similar-users scores. ✅ *(done early, on 12/3)* |
| Sat 12/5 | OpenAI pick: prompt, structured JSON output, validation, save requests and recommendations to history. "Pick for me" page, results cards with "why", advanced search panel. ✅ *(done early, on 12/3)* |
| *Sun 12/6* | *Off* |
| Mon 12/7 | Watchlist, "not interested" / "seen it", recommendation history page. Schedule nightly TMDB sync with Vercel Cron. ✅ *(done early, on 12/3; cron needs `CRON_SECRET` set in Vercel)* |
| Tue 12/8 | Group mode: create groups, add members by username, add guests with liked movies, combined candidate query, group LLM prompt and group results UI. ✅ *(done early, on 12/3)* |
| Wed 12/9 | UI polish, loading and error states, mobile layout. Have friends test it; fix bugs, tune scoring weights and prompt. *(UI polish, error/404 pages and mobile layout done early, on 12/3; friend testing and tuning still to do.)* |
| Thu 12/10 | Final deploy, README with screenshots and setup steps, update log, then submit. |

**If a day runs over:** the first things to simplify are group mode (drop guests, or support only "anyone in the group has the service") and the similar-users scoring factor (keep its weight at 0 until there are enough users). Both can be cut without breaking the core "Pick for me" flow.

## Open Questions / Risks
- **TMDB availability data** is per region and can be out of date. Start with US only and show "data from JustWatch".
- **LLM cost and speed:** keep the candidate list small (~40) and use a small, cheap OpenAI model.
- **Cold start:** new users with few ratings get popularity-based candidates until they've rated more movies.
- **Similar users needs lots of users:** with only a few users, this factor won't have much data. Its weight scales with how much rating overlap exists. One option is to seed the database with ratings from the public MovieLens dataset (its `links.csv` maps movies to TMDB IDs) so this factor works from day one.
- **Embedding cost:** each movie is embedded once and stored, so cost stays very low. Only new movies from the nightly sync need embeddings.
