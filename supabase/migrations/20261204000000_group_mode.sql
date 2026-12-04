-- Group mode: groups of registered users and guests, and group scoring.
--
-- Also splits the 12/4 scoring into reusable pieces so solo and group
-- picks share one formula:
--   private.filter_candidates  which movies are eligible (services, exclusions, filters)
--   private.score_movies       scores movies for any set of ratings (a user's, or a guest's likes as 5★)
--   private.score_candidates   solo: same signature and results as before
--   private.score_group_candidates  group: blends every member's score

-- ============================================================
-- Tables
-- ============================================================

-- A group belongs to the user who made it. Other members don't see it;
-- they're just the people the owner watches with.
create table public.groups (
  id                   uuid primary key default gen_random_uuid(),
  owner_id             uuid not null references public.profiles (id) on delete cascade,
  name                 text not null check (char_length(btrim(name)) between 1 and 50),
  -- false: a movie counts if ANY member has the service; true: ALL registered members must.
  require_all_services boolean not null default false,
  created_at           timestamptz not null default now()
);

create index groups_owner_id_idx on public.groups (owner_id);

-- Each member is either a registered user or a named guest (exactly one).
create table public.group_members (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.groups (id) on delete cascade,
  user_id    uuid references public.profiles (id) on delete cascade,
  guest_name text check (char_length(btrim(guest_name)) between 1 and 30),
  added_at   timestamptz not null default now(),
  check ((user_id is null) <> (guest_name is null)),
  unique (group_id, user_id)
);

create index group_members_group_id_idx on public.group_members (group_id);
create index group_members_user_id_idx  on public.group_members (user_id);

-- Movies a guest likes (they have no account, so no ratings).
create table public.guest_likes (
  member_id uuid    not null references public.group_members (id) on delete cascade,
  movie_id  integer not null references public.movies (id) on delete cascade,
  primary key (member_id, movie_id)
);

create index guest_likes_movie_id_idx on public.guest_likes (movie_id);

-- Group picks are saved in history like solo picks.
alter table public.recommendation_requests
  add constraint recommendation_requests_group_id_fkey
  foreign key (group_id) references public.groups (id) on delete set null;

create index recommendation_requests_group_id_idx on public.recommendation_requests (group_id);

-- ============================================================
-- Row-level security: only the owner can see or change a group.
-- ============================================================

alter table public.groups        enable row level security;
alter table public.group_members enable row level security;
alter table public.guest_likes   enable row level security;

create policy "Owners manage their groups" on public.groups
  for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

create policy "Owners manage their group members" on public.group_members
  for all to authenticated
  using (exists (
    select 1 from public.groups g
    where g.id = group_id and g.owner_id = (select auth.uid())))
  with check (exists (
    select 1 from public.groups g
    where g.id = group_id and g.owner_id = (select auth.uid())));

create policy "Owners manage their guests' likes" on public.guest_likes
  for all to authenticated
  using (exists (
    select 1 from public.group_members m
    join public.groups g on g.id = m.group_id
    where m.id = member_id and g.owner_id = (select auth.uid())))
  with check (exists (
    select 1 from public.group_members m
    join public.groups g on g.id = m.group_id
    where m.id = member_id and g.owner_id = (select auth.uid())));

-- A request may only name a group the user owns.
drop policy "Users can create their own requests" on public.recommendation_requests;
create policy "Users can create their own requests" on public.recommendation_requests
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and (group_id is null or exists (
      select 1 from public.groups g
      where g.id = group_id and g.owner_id = (select auth.uid())))
  );

revoke all on public.groups, public.group_members, public.guest_likes from anon, authenticated;
grant select, insert, delete on public.groups to authenticated;
grant update (name, require_all_services) on public.groups to authenticated;
grant select, insert, delete on public.group_members, public.guest_likes to authenticated;

-- ============================================================
-- Scoring, split into reusable pieces
-- ============================================================

-- Movies streaming in a region on any of the given services, not excluded,
-- and within the advanced-search filters.
create function private.filter_candidates(
  p_region          text,
  p_service_ids     integer[],
  p_exclude_ids     integer[],
  p_genre_ids       integer[] default null,
  p_max_runtime     integer   default null,
  p_min_year        integer   default null,
  p_max_year        integer   default null,
  p_certifications  text[]    default null
)
returns setof integer
language sql
stable
security definer
set search_path = ''
as $$
  select m.id
  from public.movies m
  where exists (
          select 1 from public.movie_availability a
          where a.movie_id = m.id
            and a.region = p_region
            and a.service_id = any (p_service_ids))
    and not (m.id = any (coalesce(p_exclude_ids, '{}')))
    and (p_genre_ids is null or exists (
          select 1 from public.movie_genres g
          where g.movie_id = m.id and g.genre_id = any (p_genre_ids)))
    and (p_max_runtime is null or m.runtime <= p_max_runtime)
    and (p_min_year is null or extract(year from m.release_date) >= p_min_year)
    and (p_max_year is null or extract(year from m.release_date) <= p_max_year)
    and (p_certifications is null or m.certification = any (p_certifications));
$$;

-- Scores p_movie_ids for one person, given their ratings as two parallel
-- arrays (movie ids and 1-5 stars). p_self is their user id, or null for a
-- guest, so they don't count as their own "similar user".
-- Same three factors and weights as before; each part is 0-1.
create function private.score_movies(
  p_rated_ids integer[],
  p_ratings   integer[],
  p_self      uuid,
  p_movie_ids integer[]
)
returns table (
  movie_id            integer,
  score               numeric,
  rules_score         numeric,
  taste_score         numeric,
  similar_users_score numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- Weights (tuned by testing). Rules is split into its own three parts.
  w_rules           constant numeric := 0.35;
  w_taste           constant numeric := 0.45;
  w_similar_max     constant numeric := 0.20;
  rules_genre       constant numeric := 0.5;
  rules_quality     constant numeric := 0.3;
  rules_popularity  constant numeric := 0.2;
  -- Similar users: minimum shared ratings, and how many neighbors to use.
  min_overlap       constant integer := 3;
  max_neighbors     constant integer := 30;

  v_taste      extensions.vector;
  v_nb_users   uuid[];
  v_nb_weights numeric[];
  v_strength   numeric;  -- total neighbor weight: how much similar-users data there is
  v_w_taste    numeric;
  v_w_sim      numeric;
begin
  -- Taste vector: weighted average of 4-5 star embeddings (a 5 counts twice).
  select extensions.avg(e.embedding) into v_taste
  from unnest(p_rated_ids, p_ratings) as mine (mid, stars)
  join public.movie_embeddings e on e.movie_id = mine.mid
  cross join lateral generate_series(1, mine.stars - 3)
  where mine.stars >= 4;

  -- Neighbors: users who rated at least min_overlap of the same movies.
  -- agreement is 1 when ratings match exactly and 0.5 when they're 2 stars
  -- apart on average; only agreement above 0.5 counts, scaled up by overlap.
  select coalesce(array_agg(x.user_id), '{}'), coalesce(array_agg(x.w), '{}'),
         coalesce(sum(x.w), 0)
    into v_nb_users, v_nb_weights, v_strength
  from (
    select n.user_id, n.w
    from (
      select o.user_id,
             greatest(1 - avg(abs(o.rating - mine.stars)) / 4.0 - 0.5, 0) * 2
               * count(*)::numeric / (count(*) + 5) as w
      from unnest(p_rated_ids, p_ratings) as mine (mid, stars)
      join public.ratings o on o.movie_id = mine.mid and o.user_id is distinct from p_self
      group by o.user_id
      having count(*) >= min_overlap
    ) n
    where n.w > 0
    order by n.w desc
    limit max_neighbors
  ) x;

  -- Taste weight is 0 until they've liked something; similar-users
  -- weight grows with how much agreeing rating data there is.
  v_w_taste := case when v_taste is null then 0 else w_taste end;
  v_w_sim   := w_similar_max * least(1, v_strength / 2);

  return query
  with
  mine as (
    select r.mid, r.stars from unnest(p_rated_ids, p_ratings) as r (mid, stars)
  ),
  neighbors as (
    select nb.user_id, nb.w from unnest(v_nb_users, v_nb_weights) as nb (user_id, w)
  ),
  candidates as (
    select m.id, m.vote_average, m.popularity
    from public.movies m
    where m.id = any (p_movie_ids)
  ),
  -- Genre affinity from -1 to 1: average of (rating - 3) / 2 per genre,
  -- shrunk toward 0 when they've rated few movies in that genre.
  genre_affinity as (
    select g.genre_id, sum((r.stars - 3) / 2.0) / (count(*) + 2) as aff
    from mine r
    join public.movie_genres g on g.movie_id = r.mid
    group by g.genre_id
  ),
  genre_scores as (
    select c.id, avg(coalesce(ga.aff, 0)) as aff
    from candidates c
    join public.movie_genres g on g.movie_id = c.id
    left join genre_affinity ga on ga.genre_id = g.genre_id
    group by c.id
  ),
  taste as (
    select c.id, 1 - (e.embedding operator(extensions.<=>) v_taste) as sim
    from candidates c
    join public.movie_embeddings e on e.movie_id = c.id
    where v_taste is not null
  ),
  -- Neighbors' opinion from -1 to 1, shrunk toward 0 when few neighbors rated it.
  similar_scores as (
    select r.movie_id as id, sum(n.w * (r.rating - 3) / 2.0) / (sum(n.w) + 0.5) as opinion
    from neighbors n
    join public.ratings r on r.user_id = n.user_id
    where r.movie_id in (select id from candidates)
    group by r.movie_id
  ),
  parts as (
    select
      c.id,
      rules_genre * (coalesce(gs.aff, 0) + 1) / 2
        + rules_quality * coalesce(c.vote_average, 5) / 10
        + rules_popularity * percent_rank() over (order by coalesce(c.popularity, 0))
        as rules,
      -- Similarities cluster in a narrow band, so stretch them to 0-1.
      coalesce(
        (t.sim - min(t.sim) over ()) / nullif(max(t.sim) over () - min(t.sim) over (), 0),
        0.5) as taste,
      (coalesce(s.opinion, 0) + 1) / 2 as similar_users
    from candidates c
    left join genre_scores gs on gs.id = c.id
    left join taste t on t.id = c.id
    left join similar_scores s on s.id = c.id
  )
  select
    p.id,
    round(((w_rules * p.rules + v_w_taste * p.taste + v_w_sim * p.similar_users)
           / (w_rules + v_w_taste + v_w_sim))::numeric, 4),
    round(p.rules::numeric, 4),
    round(p.taste::numeric, 4),
    round(p.similar_users::numeric, 4)
  from parts p;
end;
$$;

-- Solo scoring, rebuilt on the pieces above. Same signature and results.
create or replace function private.score_candidates(
  p_user_id         uuid,
  p_genre_ids       integer[] default null,
  p_max_runtime     integer   default null,
  p_min_year        integer   default null,
  p_max_year        integer   default null,
  p_certifications  text[]    default null,
  p_limit           integer   default 40
)
returns table (
  movie_id            integer,
  score               numeric,
  rules_score         numeric,
  taste_score         numeric,
  similar_users_score numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_region     text;
  v_rated_ids  integer[];
  v_ratings    integer[];
  v_services   integer[];
  v_dismissed  integer[];
  v_candidates integer[];
begin
  select pr.region into v_region from public.profiles pr where pr.id = p_user_id;
  if v_region is null then
    return;  -- unknown user
  end if;

  select coalesce(array_agg(r.movie_id order by r.movie_id), '{}'),
         coalesce(array_agg(r.rating::integer order by r.movie_id), '{}')
    into v_rated_ids, v_ratings
  from public.ratings r where r.user_id = p_user_id;

  select coalesce(array_agg(us.service_id), '{}') into v_services
  from public.user_services us where us.user_id = p_user_id;

  select coalesce(array_agg(d.movie_id), '{}') into v_dismissed
  from public.dismissed_movies d where d.user_id = p_user_id;

  select coalesce(array_agg(c), '{}') into v_candidates
  from private.filter_candidates(
    v_region, v_services, v_rated_ids || v_dismissed,
    p_genre_ids, p_max_runtime, p_min_year, p_max_year, p_certifications) as c;

  return query
  select s.movie_id, s.score, s.rules_score, s.taste_score, s.similar_users_score
  from private.score_movies(v_rated_ids, v_ratings, p_user_id, v_candidates) s
  order by s.score desc, s.movie_id
  limit least(greatest(coalesce(p_limit, 40), 1), 100);
end;
$$;

-- ------------------------------------------------------------
-- Group scoring. Every member (registered or guest) scores every
-- candidate; the group score blends the average with the lowest member's
-- score, so a movie nobody dislikes beats one only one person loves.
-- ------------------------------------------------------------
create function private.score_group_candidates(
  p_group_id        uuid,
  p_genre_ids       integer[] default null,
  p_max_runtime     integer   default null,
  p_min_year        integer   default null,
  p_max_year        integer   default null,
  p_certifications  text[]    default null,
  p_limit           integer   default 40
)
returns table (
  movie_id  integer,
  score     numeric,
  avg_score numeric,
  min_score numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  w_average constant numeric := 0.5;  -- the rest goes to the lowest member's score

  v_owner       uuid;
  v_require_all boolean;
  v_region      text;
  v_users       integer;
  v_services    integer[];
  v_excluded    integer[];
  v_candidates  integer[];
begin
  select g.owner_id, g.require_all_services into v_owner, v_require_all
  from public.groups g where g.id = p_group_id;
  if v_owner is null then
    return;  -- unknown group
  end if;
  select pr.region into v_region from public.profiles pr where pr.id = v_owner;

  -- Services: any registered member's, or only those every registered member has.
  select count(*) into v_users
  from public.group_members gm where gm.group_id = p_group_id and gm.user_id is not null;

  select coalesce(array_agg(s.service_id), '{}') into v_services
  from (
    select us.service_id
    from public.group_members gm
    join public.user_services us on us.user_id = gm.user_id
    where gm.group_id = p_group_id
    group by us.service_id
    having not v_require_all or count(distinct gm.user_id) = v_users
  ) s;

  -- Exclude anything any member has rated, dismissed or (guests) liked.
  select coalesce(array_agg(distinct x.mid), '{}') into v_excluded
  from (
    select r.movie_id as mid
    from public.group_members gm join public.ratings r on r.user_id = gm.user_id
    where gm.group_id = p_group_id
    union all
    select d.movie_id
    from public.group_members gm join public.dismissed_movies d on d.user_id = gm.user_id
    where gm.group_id = p_group_id
    union all
    select gl.movie_id
    from public.group_members gm join public.guest_likes gl on gl.member_id = gm.id
    where gm.group_id = p_group_id
  ) x;

  select coalesce(array_agg(c), '{}') into v_candidates
  from private.filter_candidates(
    v_region, v_services, v_excluded,
    p_genre_ids, p_max_runtime, p_min_year, p_max_year, p_certifications) as c;

  return query
  with members as (
    -- Each member's ratings as parallel arrays; a guest's likes count as 5 stars.
    select gm.user_id,
           coalesce(a.ids, '{}') as ids,
           coalesce(a.stars, '{}') as stars
    from public.group_members gm
    cross join lateral (
      select array_agg(x.mid order by x.mid) as ids,
             array_agg(x.stars order by x.mid) as stars
      from (
        select r.movie_id as mid, r.rating::integer as stars
        from public.ratings r where r.user_id = gm.user_id
        union all
        select gl.movie_id, 5 from public.guest_likes gl where gl.member_id = gm.id
      ) x
    ) a
    where gm.group_id = p_group_id
  ),
  per_member as (
    select s.movie_id as mid, s.score
    from members m
    cross join lateral private.score_movies(m.ids, m.stars, m.user_id, v_candidates) s
  )
  select pm.mid,
         round(w_average * avg(pm.score) + (1 - w_average) * min(pm.score), 4),
         round(avg(pm.score), 4),
         round(min(pm.score), 4)
  from per_member pm
  group by pm.mid
  order by 2 desc, pm.mid
  limit least(greatest(coalesce(p_limit, 40), 1), 100);
end;
$$;

revoke execute on function private.filter_candidates(text, integer[], integer[], integer[], integer, integer, integer, text[])
  from public, anon, authenticated;
revoke execute on function private.score_movies(integer[], integer[], uuid, integer[])
  from public, anon, authenticated;
revoke execute on function private.score_group_candidates(uuid, integer[], integer, integer, integer, text[], integer)
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- What the app calls for a group pick. Only the group's owner may use it.
--   supabase.rpc("recommend_group_candidates", { p_group_id, p_max_runtime: 120 })
-- ------------------------------------------------------------
create function public.recommend_group_candidates(
  p_group_id        uuid,
  p_genre_ids       integer[] default null,
  p_max_runtime     integer   default null,
  p_min_year        integer   default null,
  p_max_year        integer   default null,
  p_certifications  text[]    default null,
  p_limit           integer   default 40
)
returns table (
  movie_id  integer,
  score     numeric,
  avg_score numeric,
  min_score numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.groups g where g.id = p_group_id and g.owner_id = auth.uid()
  ) then
    raise exception 'Group not found' using errcode = '42501';
  end if;
  return query
  select * from private.score_group_candidates(
    p_group_id, p_genre_ids, p_max_runtime, p_min_year, p_max_year, p_certifications, p_limit);
end;
$$;

revoke execute on function public.recommend_group_candidates(uuid, integer[], integer, integer, integer, text[], integer)
  from public, anon;
grant execute on function public.recommend_group_candidates(uuid, integer[], integer, integer, integer, text[], integer)
  to authenticated;
