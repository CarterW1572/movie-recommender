-- Initial schema: movie catalog, user profiles and per-user data.
-- Not included yet (added later in their own migrations):
--   * movie_embeddings + pgvector        (12/5)
--   * groups, group_members, guest_likes (12/11)

-- ============================================================
-- Movie catalog (filled by the TMDB sync using the secret key)
-- IDs are TMDB's own IDs so rows can be upserted directly.
-- ============================================================

create table public.streaming_services (
  id        integer primary key,          -- TMDB provider_id
  name      text not null,
  logo_path text
);

create table public.genres (
  id   integer primary key,               -- TMDB genre id
  name text not null
);

create table public.movies (
  id            integer primary key,      -- TMDB movie id
  title         text not null,
  overview      text,
  release_date  date,
  runtime       integer check (runtime > 0),
  certification text,                     -- US rating: G, PG, PG-13, R, NC-17
  poster_path   text,
  vote_average  numeric check (vote_average between 0 and 10),
  popularity    numeric check (popularity >= 0),
  synced_at     timestamptz not null default now()
);

create index movies_release_date_idx on public.movies (release_date);
create index movies_popularity_idx   on public.movies (popularity desc);

create table public.movie_genres (
  movie_id integer not null references public.movies (id) on delete cascade,
  genre_id integer not null references public.genres (id) on delete cascade,
  primary key (movie_id, genre_id)
);

create index movie_genres_genre_id_idx on public.movie_genres (genre_id);

create table public.movie_availability (
  movie_id   integer not null references public.movies (id) on delete cascade,
  service_id integer not null references public.streaming_services (id) on delete cascade,
  region     text    not null check (region ~ '^[A-Z]{2}$'),
  synced_at  timestamptz not null default now(),
  primary key (movie_id, service_id, region)
);

-- "Which movies are on these services in this region?"
create index movie_availability_region_service_idx
  on public.movie_availability (region, service_id, movie_id);

-- ============================================================
-- Profiles (one per Supabase Auth user)
-- ============================================================

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  username   text not null check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  region     text not null default 'US' check (region ~ '^[A-Z]{2}$'),
  created_at timestamptz not null default now()
);

-- Usernames are unique regardless of case ("Alex" and "alex" can't both exist).
create unique index profiles_username_lower_key on public.profiles (lower(username));

-- Create the profile automatically when someone signs up.
-- The sign-up form passes the username in the user's metadata:
--   supabase.auth.signUp({ email, password, options: { data: { username } } })
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, username, region)
  values (
    new.id,
    new.raw_user_meta_data ->> 'username',
    coalesce(new.raw_user_meta_data ->> 'region', 'US')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- Per-user data
-- ============================================================

create table public.user_services (
  user_id    uuid    not null references public.profiles (id) on delete cascade,
  service_id integer not null references public.streaming_services (id) on delete cascade,
  primary key (user_id, service_id)
);

create table public.ratings (
  user_id  uuid     not null references public.profiles (id) on delete cascade,
  movie_id integer  not null references public.movies (id) on delete cascade,
  rating   smallint not null check (rating between 1 and 5),
  rated_at timestamptz not null default now(),
  primary key (user_id, movie_id)
);

-- Used by the "similar users" factor: everyone who rated a given movie.
create index ratings_movie_id_idx on public.ratings (movie_id);

create table public.watchlist (
  user_id  uuid    not null references public.profiles (id) on delete cascade,
  movie_id integer not null references public.movies (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (user_id, movie_id)
);

create table public.dismissed_movies (
  user_id      uuid    not null references public.profiles (id) on delete cascade,
  movie_id     integer not null references public.movies (id) on delete cascade,
  reason       text    not null check (reason in ('not_interested', 'seen')),
  dismissed_at timestamptz not null default now(),
  primary key (user_id, movie_id)
);

create table public.recommendation_requests (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  group_id   uuid,                        -- foreign key to groups added with group mode
  filters    jsonb not null default '{}'::jsonb,
  prompt     text,
  created_at timestamptz not null default now()
);

create index recommendation_requests_user_created_idx
  on public.recommendation_requests (user_id, created_at desc);

create table public.recommendations (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid     not null references public.recommendation_requests (id) on delete cascade,
  movie_id    integer  not null references public.movies (id) on delete cascade,
  rank        smallint not null check (rank between 1 and 3),
  explanation text     not null,
  unique (request_id, rank),
  unique (request_id, movie_id)
);

create index recommendations_movie_id_idx on public.recommendations (movie_id);

-- ============================================================
-- Row-level security
-- (select auth.uid()) is wrapped in a subquery so Postgres evaluates it
-- once per query instead of once per row.
-- ============================================================

-- Catalog: anyone may read; only the secret key (which bypasses RLS) may write.
alter table public.streaming_services enable row level security;
alter table public.genres             enable row level security;
alter table public.movies             enable row level security;
alter table public.movie_genres       enable row level security;
alter table public.movie_availability enable row level security;

create policy "Catalog is readable by everyone" on public.streaming_services
  for select to anon, authenticated using (true);
create policy "Catalog is readable by everyone" on public.genres
  for select to anon, authenticated using (true);
create policy "Catalog is readable by everyone" on public.movies
  for select to anon, authenticated using (true);
create policy "Catalog is readable by everyone" on public.movie_genres
  for select to anon, authenticated using (true);
create policy "Catalog is readable by everyone" on public.movie_availability
  for select to anon, authenticated using (true);

-- Profiles: logged-in users can see usernames (needed to add friends in
-- group mode) but can only change their own. Rows are created by the trigger.
alter table public.profiles enable row level security;

create policy "Profiles are readable by logged-in users" on public.profiles
  for select to authenticated using (true);
create policy "Users can update their own profile" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Per-user tables: each user can only see and change their own rows.
alter table public.user_services           enable row level security;
alter table public.ratings                 enable row level security;
alter table public.watchlist               enable row level security;
alter table public.dismissed_movies        enable row level security;
alter table public.recommendation_requests enable row level security;
alter table public.recommendations         enable row level security;

create policy "Users manage their own services" on public.user_services
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their own ratings" on public.ratings
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their own watchlist" on public.watchlist
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their own dismissed movies" on public.dismissed_movies
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- History is append-only for users: read, create and delete, but not edit.
create policy "Users can read their own requests" on public.recommendation_requests
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can create their own requests" on public.recommendation_requests
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users can delete their own requests" on public.recommendation_requests
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "Users can read recommendations for their requests" on public.recommendations
  for select to authenticated
  using (exists (
    select 1 from public.recommendation_requests r
    where r.id = request_id and r.user_id = (select auth.uid())
  ));
create policy "Users can add recommendations to their requests" on public.recommendations
  for insert to authenticated
  with check (exists (
    select 1 from public.recommendation_requests r
    where r.id = request_id and r.user_id = (select auth.uid())
  ));

-- ============================================================
-- Table privileges (RLS above decides which rows; these decide which actions)
-- ============================================================

revoke all on public.streaming_services, public.genres, public.movies,
              public.movie_genres, public.movie_availability
  from anon, authenticated;
grant select on public.streaming_services, public.genres, public.movies,
                public.movie_genres, public.movie_availability
  to anon, authenticated;

revoke all on public.profiles, public.user_services, public.ratings,
              public.watchlist, public.dismissed_movies,
              public.recommendation_requests, public.recommendations
  from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (username, region) on public.profiles to authenticated;

grant select, insert, update, delete
  on public.user_services, public.ratings, public.watchlist, public.dismissed_movies
  to authenticated;

grant select, insert, delete on public.recommendation_requests to authenticated;
grant select, insert         on public.recommendations         to authenticated;

-- The trigger function runs as its owner; nobody should call it directly.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
