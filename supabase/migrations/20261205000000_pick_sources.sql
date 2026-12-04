-- ============================================================
-- Advanced search: watchlist and "already seen" options
-- ============================================================
--
-- p_watchlist  'any'      anything (default)
--              'prefer'   watchlisted movies get a score boost
--              'only'     only movies on the watchlist (groups: anyone's)
--              'everyone' groups: only movies on every account holder's watchlist
--
-- p_seen       'new'      nothing anyone has seen (default; the old behavior)
--              'some_new' groups: at least one person hasn't seen it
--              'include'  rewatches allowed
--              'only'     only rewatches (groups: everyone has seen it)
--
-- "Seen" means rated, marked "Seen it", or (guests) listed as a like.
-- A movie can only come back as a rewatch if everyone who saw it liked it:
-- rated it 4★+, or marked it "Seen it" without rating it, or is a guest who
-- likes it. "Not interested" movies are never picked.

-- ------------------------------------------------------------
-- filter_candidates gains p_only_ids: when not null, only these movies.
-- ------------------------------------------------------------
drop function private.filter_candidates(text, integer[], integer[], integer[], integer, integer, integer, text[]);

create function private.filter_candidates(
  p_region          text,
  p_service_ids     integer[],
  p_exclude_ids     integer[],
  p_only_ids        integer[] default null,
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
    and (p_only_ids is null or m.id = any (p_only_ids))
    and (p_genre_ids is null or exists (
          select 1 from public.movie_genres g
          where g.movie_id = m.id and g.genre_id = any (p_genre_ids)))
    and (p_max_runtime is null or m.runtime <= p_max_runtime)
    and (p_min_year is null or extract(year from m.release_date) >= p_min_year)
    and (p_max_year is null or extract(year from m.release_date) <= p_max_year)
    and (p_certifications is null or m.certification = any (p_certifications));
$$;

-- ------------------------------------------------------------
-- Which movies the seen option leaves out (exclude_ids) or limits to
-- (only_ids, null for no limit), for a set of people: account holders by
-- user id and guests by group_members id.
-- ------------------------------------------------------------
create function private.seen_rules(
  p_user_ids  uuid[],
  p_guest_ids uuid[],
  p_seen      text
)
returns table (exclude_ids integer[], only_ids integer[])
language sql
stable
security definer
set search_path = ''
as $$
  with marks as (
    select r.user_id as person, r.movie_id, r.rating::integer as stars,
           false as seen_mark, false as not_interested
    from public.ratings r where r.user_id = any (p_user_ids)
    union all
    select d.user_id, d.movie_id, null, d.reason = 'seen', d.reason = 'not_interested'
    from public.dismissed_movies d where d.user_id = any (p_user_ids)
    union all
    select gl.member_id, gl.movie_id, 5, false, false
    from public.guest_likes gl where gl.member_id = any (p_guest_ids)
  ),
  per_person as (
    select m.person, m.movie_id,
           bool_or(m.stars is not null or m.seen_mark) as seen,
           -- A rating decides whether they liked it; otherwise "Seen it" counts as liked.
           coalesce(max(m.stars) >= 4, bool_or(m.seen_mark)) as liked,
           bool_or(m.not_interested) as not_interested
    from marks m
    group by m.person, m.movie_id
  ),
  per_movie as (
    select p.movie_id,
           count(*) filter (where p.seen) as seen_by,
           count(*) filter (where p.seen and p.liked) as liked_by,
           bool_or(p.not_interested or (p.seen and not p.liked)) as blocked
    from per_person p
    group by p.movie_id
  ),
  people as (
    select coalesce(cardinality(p_user_ids), 0) + coalesce(cardinality(p_guest_ids), 0) as n
  )
  select
    coalesce(array_agg(pm.movie_id) filter (where
      case p_seen
        when 'include'  then pm.blocked
        when 'only'     then pm.blocked
        when 'some_new' then pm.blocked or pm.seen_by >= (select n from people)
        else pm.blocked or pm.seen_by > 0  -- 'new'
      end), '{}'),
    case when p_seen = 'only' then
      coalesce(array_agg(pm.movie_id) filter (where
        not pm.blocked and pm.liked_by >= (select n from people)), '{}')
    end
  from per_movie pm;
$$;

-- ------------------------------------------------------------
-- How many of the given account holders have each movie on their watchlist.
-- ------------------------------------------------------------
create function private.watchlist_counts(p_user_ids uuid[])
returns table (movie_id integer, saved_by integer)
language sql
stable
security definer
set search_path = ''
as $$
  select w.movie_id, count(distinct w.user_id)::integer
  from public.watchlist w
  where w.user_id = any (p_user_ids)
  group by w.movie_id;
$$;

-- ------------------------------------------------------------
-- Solo scoring with the new options.
-- ------------------------------------------------------------
drop function public.recommend_candidates(integer[], integer, integer, integer, text[], integer);
drop function private.score_candidates(uuid, integer[], integer, integer, integer, text[], integer);

create function private.score_candidates(
  p_user_id         uuid,
  p_genre_ids       integer[] default null,
  p_max_runtime     integer   default null,
  p_min_year        integer   default null,
  p_max_year        integer   default null,
  p_certifications  text[]    default null,
  p_limit           integer   default 40,
  p_watchlist       text      default 'any',
  p_seen            text      default 'new'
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
  w_watchlist_boost constant numeric := 0.1;  -- added for 'prefer'

  v_region     text;
  v_rated_ids  integer[];
  v_ratings    integer[];
  v_services   integer[];
  v_exclude    integer[];
  v_only       integer[];
  v_saved      integer[];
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

  -- Solo has no 'some_new' (it's the same as 'new' for one person).
  select sr.exclude_ids, sr.only_ids into v_exclude, v_only
  from private.seen_rules(array[p_user_id], '{}', coalesce(nullif(p_seen, 'some_new'), 'new')) sr;

  select coalesce(array_agg(wc.movie_id), '{}') into v_saved
  from private.watchlist_counts(array[p_user_id]) wc;

  if p_watchlist in ('only', 'everyone') then
    v_only := case when v_only is null then v_saved
                   else array(select unnest(v_only) intersect select unnest(v_saved)) end;
  end if;

  select coalesce(array_agg(c), '{}') into v_candidates
  from private.filter_candidates(
    v_region, v_services, v_exclude, v_only,
    p_genre_ids, p_max_runtime, p_min_year, p_max_year, p_certifications) as c;

  return query
  select s.movie_id,
         case when p_watchlist = 'prefer' and s.movie_id = any (v_saved)
              then s.score + w_watchlist_boost else s.score end as score,
         s.rules_score, s.taste_score, s.similar_users_score
  from private.score_movies(v_rated_ids, v_ratings, p_user_id, v_candidates) s
  order by 2 desc, s.movie_id
  limit least(greatest(coalesce(p_limit, 40), 1), 100);
end;
$$;

-- ------------------------------------------------------------
-- Group scoring with the new options.
-- ------------------------------------------------------------
drop function public.recommend_group_candidates(uuid, integer[], integer, integer, integer, text[], integer);
drop function private.score_group_candidates(uuid, integer[], integer, integer, integer, text[], integer);

create function private.score_group_candidates(
  p_group_id        uuid,
  p_genre_ids       integer[] default null,
  p_max_runtime     integer   default null,
  p_min_year        integer   default null,
  p_max_year        integer   default null,
  p_certifications  text[]    default null,
  p_limit           integer   default 40,
  p_watchlist       text      default 'any',
  p_seen            text      default 'new'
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
  w_average         constant numeric := 0.5;  -- the rest goes to the lowest member's score
  w_watchlist_boost constant numeric := 0.1;  -- 'prefer': scaled by the share of accounts that saved it

  v_owner       uuid;
  v_require_all boolean;
  v_region      text;
  v_user_ids    uuid[];
  v_guest_ids   uuid[];
  v_users       integer;
  v_services    integer[];
  v_exclude     integer[];
  v_only        integer[];
  v_saved       integer[];
  v_candidates  integer[];
begin
  select g.owner_id, g.require_all_services into v_owner, v_require_all
  from public.groups g where g.id = p_group_id;
  if v_owner is null then
    return;  -- unknown group
  end if;
  select pr.region into v_region from public.profiles pr where pr.id = v_owner;

  select coalesce(array_agg(gm.user_id) filter (where gm.user_id is not null), '{}'),
         coalesce(array_agg(gm.id) filter (where gm.user_id is null), '{}')
    into v_user_ids, v_guest_ids
  from public.group_members gm where gm.group_id = p_group_id;
  v_users := cardinality(v_user_ids);

  -- Services: any registered member's, or only those every registered member has.
  select coalesce(array_agg(s.service_id), '{}') into v_services
  from (
    select us.service_id
    from public.user_services us
    where us.user_id = any (v_user_ids)
    group by us.service_id
    having not v_require_all or count(distinct us.user_id) = v_users
  ) s;

  select sr.exclude_ids, sr.only_ids into v_exclude, v_only
  from private.seen_rules(v_user_ids, v_guest_ids, coalesce(p_seen, 'new')) sr;

  -- 'only': on anyone's watchlist. 'everyone': on every account holder's.
  if p_watchlist in ('only', 'everyone') then
    select coalesce(array_agg(wc.movie_id), '{}') into v_saved
    from private.watchlist_counts(v_user_ids) wc
    where p_watchlist = 'only' or wc.saved_by >= v_users;
    v_only := case when v_only is null then v_saved
                   else array(select unnest(v_only) intersect select unnest(v_saved)) end;
  end if;

  select coalesce(array_agg(c), '{}') into v_candidates
  from private.filter_candidates(
    v_region, v_services, v_exclude, v_only,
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
  ),
  boost as (
    select wc.movie_id as mid,
           w_watchlist_boost * wc.saved_by / greatest(v_users, 1) as b
    from private.watchlist_counts(v_user_ids) wc
    where p_watchlist = 'prefer'
  )
  select pm.mid,
         round(w_average * avg(pm.score) + (1 - w_average) * min(pm.score)
               + coalesce(max(b.b), 0), 4),
         round(avg(pm.score), 4),
         round(min(pm.score), 4)
  from per_member pm
  left join boost b on b.mid = pm.mid
  group by pm.mid
  order by 2 desc, pm.mid
  limit least(greatest(coalesce(p_limit, 40), 1), 100);
end;
$$;

revoke execute on function private.filter_candidates(text, integer[], integer[], integer[], integer[], integer, integer, integer, text[])
  from public, anon, authenticated;
revoke execute on function private.seen_rules(uuid[], uuid[], text)
  from public, anon, authenticated;
revoke execute on function private.watchlist_counts(uuid[])
  from public, anon, authenticated;
revoke execute on function private.score_candidates(uuid, integer[], integer, integer, integer, text[], integer, text, text)
  from public, anon, authenticated;
revoke execute on function private.score_group_candidates(uuid, integer[], integer, integer, integer, text[], integer, text, text)
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- What the app calls. Same as before plus the two options.
-- ------------------------------------------------------------
create function public.recommend_candidates(
  p_genre_ids       integer[] default null,
  p_max_runtime     integer   default null,
  p_min_year        integer   default null,
  p_max_year        integer   default null,
  p_certifications  text[]    default null,
  p_limit           integer   default 40,
  p_watchlist       text      default 'any',
  p_seen            text      default 'new'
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
    auth.uid(), p_genre_ids, p_max_runtime, p_min_year, p_max_year, p_certifications, p_limit,
    p_watchlist, p_seen);
end;
$$;

create function public.recommend_group_candidates(
  p_group_id        uuid,
  p_genre_ids       integer[] default null,
  p_max_runtime     integer   default null,
  p_min_year        integer   default null,
  p_max_year        integer   default null,
  p_certifications  text[]    default null,
  p_limit           integer   default 40,
  p_watchlist       text      default 'any',
  p_seen            text      default 'new'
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
    p_group_id, p_genre_ids, p_max_runtime, p_min_year, p_max_year, p_certifications, p_limit,
    p_watchlist, p_seen);
end;
$$;

revoke execute on function public.recommend_candidates(integer[], integer, integer, integer, text[], integer, text, text)
  from public, anon;
grant execute on function public.recommend_candidates(integer[], integer, integer, integer, text[], integer, text, text)
  to authenticated;
revoke execute on function public.recommend_group_candidates(uuid, integer[], integer, integer, integer, text[], integer, text, text)
  from public, anon;
grant execute on function public.recommend_group_candidates(uuid, integer[], integer, integer, integer, text[], integer, text, text)
  to authenticated;
