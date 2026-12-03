-- Candidate scoring: stage 1 of "Pick for me".
-- Narrows the catalog to movies the user can stream and hasn't seen, then
-- combines three scores (each 0-1):
--   rules         genre affinity from the user's ratings + TMDB vote average + popularity
--   taste         cosine similarity to the user's taste vector (embeddings)
--   similar_users what users whose ratings agree with this user's thought of it
-- The top ~40 go to the LLM, which picks 1-3 (stage 2).

-- Not exposed through the API (only public and graphql_public are).
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ------------------------------------------------------------
-- Scores candidates for any user. Bypasses RLS (security definer) because
-- the similar-users factor reads other users' ratings, so only trusted SQL
-- may call it: the public wrapper below, and group mode later.
-- ------------------------------------------------------------
create function private.score_candidates(
  p_user_id         uuid,
  p_genre_ids       integer[] default null,  -- any of these genres
  p_max_runtime     integer   default null,  -- minutes
  p_min_year        integer   default null,
  p_max_year        integer   default null,
  p_certifications  text[]    default null,  -- e.g. {G,PG,PG-13}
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

  v_region   text;
  v_taste    extensions.vector;
  v_nb_users   uuid[];
  v_nb_weights numeric[];
  v_strength numeric;  -- total neighbor weight: how much similar-users data there is
  v_w_taste  numeric;
  v_w_sim    numeric;
begin
  select pr.region into v_region from public.profiles pr where pr.id = p_user_id;
  if v_region is null then
    return;  -- unknown user
  end if;

  v_taste := public.user_taste_vector(p_user_id);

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
           greatest(1 - avg(abs(o.rating - m.rating)) / 4.0 - 0.5, 0) * 2
             * count(*)::numeric / (count(*) + 5) as w
    from public.ratings m
    join public.ratings o on o.movie_id = m.movie_id and o.user_id <> p_user_id
    where m.user_id = p_user_id
    group by o.user_id
    having count(*) >= min_overlap
  ) n
  where n.w > 0
  order by n.w desc
  limit max_neighbors
  ) x;

  -- Taste weight is 0 until the user has liked something; similar-users
  -- weight grows with how much agreeing rating data there is.
  v_w_taste := case when v_taste is null then 0 else w_taste end;
  v_w_sim   := w_similar_max * least(1, v_strength / 2);

  return query
  with
  neighbors as (
    select nb.user_id, nb.w from unnest(v_nb_users, v_nb_weights) as nb (user_id, w)
  ),
  my_services as (
    select us.service_id from public.user_services us where us.user_id = p_user_id
  ),
  candidates as (
    select m.id, m.vote_average, m.popularity
    from public.movies m
    where exists (
            select 1 from public.movie_availability a
            where a.movie_id = m.id
              and a.region = v_region
              and a.service_id in (select service_id from my_services))
      and not exists (
            select 1 from public.ratings r where r.user_id = p_user_id and r.movie_id = m.id)
      and not exists (
            select 1 from public.dismissed_movies d where d.user_id = p_user_id and d.movie_id = m.id)
      and (p_genre_ids is null or exists (
            select 1 from public.movie_genres g
            where g.movie_id = m.id and g.genre_id = any (p_genre_ids)))
      and (p_max_runtime is null or m.runtime <= p_max_runtime)
      and (p_min_year is null or extract(year from m.release_date) >= p_min_year)
      and (p_max_year is null or extract(year from m.release_date) <= p_max_year)
      and (p_certifications is null or m.certification = any (p_certifications))
  ),
  -- Genre affinity from -1 to 1: average of (rating - 3) / 2 per genre,
  -- shrunk toward 0 when the user has rated few movies in that genre.
  genre_affinity as (
    select g.genre_id, sum((r.rating - 3) / 2.0) / (count(*) + 2) as aff
    from public.ratings r
    join public.movie_genres g on g.movie_id = r.movie_id
    where r.user_id = p_user_id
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
  from parts p
  order by 2 desc, p.id
  limit least(greatest(coalesce(p_limit, 40), 1), 100);
end;
$$;

revoke execute on function private.score_candidates(uuid, integer[], integer, integer, integer, text[], integer)
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- What the app calls: always scores the logged-in user.
--   supabase.rpc("recommend_candidates", { p_max_runtime: 120 })
-- ------------------------------------------------------------
create function public.recommend_candidates(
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
begin
  if auth.uid() is null then
    raise exception 'Not logged in' using errcode = '42501';
  end if;
  return query
  select * from private.score_candidates(
    auth.uid(), p_genre_ids, p_max_runtime, p_min_year, p_max_year, p_certifications, p_limit);
end;
$$;

revoke execute on function public.recommend_candidates(integer[], integer, integer, integer, text[], integer)
  from public, anon;
grant execute on function public.recommend_candidates(integer[], integer, integer, integer, text[], integer)
  to authenticated;
