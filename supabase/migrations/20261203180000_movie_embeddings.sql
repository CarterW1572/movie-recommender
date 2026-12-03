-- Movie embeddings (pgvector) and the user "taste vector".
-- Each movie is embedded once with OpenAI (title, year, genres, overview);
-- see src/lib/embeddings.ts. Run `npm run embed` to fill missing ones.

create extension if not exists vector with schema extensions;

create table public.movie_embeddings (
  movie_id   integer primary key references public.movies (id) on delete cascade,
  embedding  extensions.vector(1536) not null,
  model      text not null,                 -- e.g. text-embedding-3-small
  created_at timestamptz not null default now()
);

-- Nearest-neighbor search by cosine distance (the <=> operator).
create index movie_embeddings_hnsw_idx
  on public.movie_embeddings
  using hnsw (embedding extensions.vector_cosine_ops);

-- Part of the catalog: readable by logged-in users, written only by the secret key.
alter table public.movie_embeddings enable row level security;

create policy "Catalog is readable by logged-in users" on public.movie_embeddings
  for select to authenticated using (true);

revoke all on public.movie_embeddings from anon, authenticated;
grant select on public.movie_embeddings to authenticated;

-- ------------------------------------------------------------
-- Taste vector: the weighted average of the embeddings of movies the user
-- rated 4 or 5 stars. A 5 counts twice as much as a 4 (each rating row is
-- repeated rating - 3 times, since pgvector has no scalar multiply).
-- Returns null until the user has rated at least one embedded movie 4+,
-- in which case recommendations fall back to the other factors.
--
-- security invoker: when a user calls it, RLS limits it to their own ratings.
-- The scoring function (security definer) can call it for any user.
-- ------------------------------------------------------------
create function public.user_taste_vector(p_user_id uuid)
returns extensions.vector
language sql
stable
security invoker
set search_path = ''
as $$
  select extensions.avg(e.embedding)
  from public.ratings r
  join public.movie_embeddings e on e.movie_id = r.movie_id
  cross join lateral generate_series(1, r.rating - 3)
  where r.user_id = p_user_id
    and r.rating >= 4;
$$;

revoke execute on function public.user_taste_vector(uuid) from public, anon;
grant execute on function public.user_taste_vector(uuid) to authenticated;
