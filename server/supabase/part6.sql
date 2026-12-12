-- Quizbolt Part 6: leaderboard, atomic round saving, daily limits
-- Paste into Supabase > SQL Editor > New query > Run. Safe to run more than once.
-- (Run schema.sql first if this is a brand-new project.)

/* ------------------------------------------------ new profile columns */
alter table profiles
  add column if not exists points_today int  not null default 0,   -- points granted on points_day (UTC)
  add column if not exists points_day   date,
  add column if not exists day_streak   int  not null default 0,   -- consecutive days played
  add column if not exists last_play_day date;

/* ------------------------------------------------------ finish_round
   Saves a finished round in ONE transaction: the round, the profile totals, the weekly /
   monthly / all-time scores. Safe to call twice for the same session (nothing is paid twice).
   Points are capped per UTC day (p_daily_cap), so a script can't pile up unlimited points. */
create or replace function finish_round(
  p_user uuid, p_session uuid, p_day date,
  p_title text, p_kind text, p_config jsonb, p_difficulty text,
  p_correct int, p_total int, p_points int, p_best_streak int, p_avg_time int,
  p_cats jsonb, p_daily_cap int
) returns jsonb
language plpgsql
as $$
declare
  prof profiles%rowtype;
  today date := (now() at time zone 'utc')::date;
  wk text := to_char(today, 'IYYY-"W"IW');
  mo text := to_char(today, 'YYYY-MM');
  used int;
  granted int;
  inserted int;
  my_before int;
  rank_before int;
  rank_after int;
  streak int;
  -- achievements (keep the goals in sync with ACHIEVEMENTS in src/utils/achievements.js)
  s_rounds int; s_perfect int; s_hard int; s_correct int; s_total int; s_best_round int; s_cats int; s_day int; s_streak int;
  wanted text[];
  new_ids text[];
begin
  insert into profiles (id) values (p_user) on conflict (id) do nothing;
  select * into prof from profiles where id = p_user for update;   -- one round at a time per player

  used := case when prof.points_day = today then prof.points_today else 0 end;
  granted := greatest(0, least(p_points, p_daily_cap - used));

  insert into rounds (user_id, session_id, day, title, kind, config, difficulty, correct, total, points, best_streak, avg_time, cats)
  values (p_user, p_session, p_day, p_title, p_kind, p_config, p_difficulty, p_correct, p_total, granted, p_best_streak, p_avg_time, p_cats)
  on conflict (session_id) do nothing;
  get diagnostics inserted = row_count;
  if inserted = 0 then   -- already saved earlier
    return jsonb_build_object('saved', false, 'points', (select points from rounds where session_id = p_session));
  end if;

  -- rank on this week's board BEFORE this round
  select coalesce(max(points), 0) into my_before from scores where user_id = p_user and period = 'week' and period_key = wk;
  select 1 + count(*) into rank_before from scores where period = 'week' and period_key = wk and points > my_before;

  insert into scores (user_id, period, period_key, points, quizzes)
  values (p_user, 'week', wk, granted, 1), (p_user, 'month', mo, granted, 1), (p_user, 'all', 'all', granted, 1)
  on conflict (user_id, period, period_key)
  do update set points = scores.points + excluded.points, quizzes = scores.quizzes + 1, updated_at = now();

  select 1 + count(*) into rank_after from scores where period = 'week' and period_key = wk and points > my_before + granted;

  streak := case
    when prof.last_play_day = p_day then prof.day_streak
    when prof.last_play_day = p_day - 1 then prof.day_streak + 1
    else 1 end;

  update profiles set
    points        = points + granted,
    best_points   = greatest(best_points, granted),
    best_streak   = greatest(best_streak, p_best_streak),
    quizzes_today = (case when quizzes_day = p_day then quizzes_today else 0 end) + 1,
    quizzes_day   = p_day,
    points_today  = used + granted,
    points_day    = today,
    day_streak    = streak,
    last_play_day = p_day
  where id = p_user;

  -- Achievements are decided HERE, from the saved rounds, so the browser can't claim them.
  select count(*), count(*) filter (where correct = total and total > 0),
         count(*) filter (where difficulty = 'hard' and total > 0 and correct::numeric / total >= 0.8),
         coalesce(sum(correct), 0), coalesce(sum(total), 0), coalesce(max(points), 0)
    into s_rounds, s_perfect, s_hard, s_correct, s_total, s_best_round
    from rounds where user_id = p_user;
  select count(distinct k.key) into s_cats from rounds r cross join lateral jsonb_object_keys(r.cats) as k(key) where r.user_id = p_user;
  select coalesce(max(c), 0) into s_day from (select count(*) as c from rounds where user_id = p_user group by day) d;
  s_streak := greatest(prof.best_streak, p_best_streak);
  s_best_round := greatest(s_best_round, prof.best_points, granted);

  wanted := array_remove(array[
    case when s_rounds >= 1 then 'first' end,
    case when s_rounds >= 10 then 'regular' end,
    case when s_perfect >= 1 then 'perfect' end,
    case when s_streak >= 5 then 'streak5' end,
    case when s_streak >= 8 then 'streak8' end,
    case when s_cats >= 5 then 'explorer' end,
    case when s_hard >= 1 then 'hard' end,
    case when s_best_round >= 1500 then 'highroller' end,
    case when s_total >= 30 and round(100.0 * s_correct / nullif(s_total, 0)) >= 80 then 'sharp' end,
    case when s_day >= 3 then 'marathon' end
  ], null);
  select coalesce(array_agg(a.aid), '{}') into new_ids from unnest(wanted) as a(aid) where prof.unlocked ->> a.aid is null;
  if array_length(new_ids, 1) > 0 then
    update profiles set unlocked = unlocked || (select jsonb_object_agg(a.aid, (extract(epoch from now()) * 1000)::bigint) from unnest(new_ids) as a(aid))
     where id = p_user;
  end if;

  return jsonb_build_object(
    'saved', true,
    'points', granted,
    'capped', granted < p_points,
    'rank_before', rank_before,
    'rank_after', rank_after,
    'total_points', prof.points + granted,
    'new_best', granted > prof.best_points and prof.best_points > 0,
    'new_streak_best', p_best_streak > prof.best_streak and p_best_streak >= 3,
    'newly_unlocked', to_jsonb(new_ids)
  );
end $$;

/* --------------------------------------------------------- get_board
   One call returns everything a leaderboard screen needs: the top rows, the player's own
   rank, the players just above and below, and the move since the previous period.
   Ties share a rank (rank = 1 + number of players with more points). */
create or replace function get_board(
  p_user uuid, p_period text, p_key text, p_prev_key text, p_scope text, p_limit int default 50
) returns jsonb
language plpgsql
stable
as $$
declare
  today date := (now() at time zone 'utc')::date;
  has_row boolean;
  my_points int;
  my_quizzes int;
  my_rank int;
  prev_points int;
  prev_rank int;
  move int := 0;
  top jsonb;
  me jsonb;
  next_row jsonb;
  behind_row jsonb;
begin
  select count(*) > 0, coalesce(max(points), 0), coalesce(max(quizzes), 0)
    into has_row, my_points, my_quizzes
    from scores where user_id = p_user and period = p_period and period_key = p_key;

  -- the board: everyone, or me plus my friends
  select 1 + count(*) into my_rank from scores s
   where s.period = p_period and s.period_key = p_key and s.points > my_points
     and (p_scope = 'everyone' or s.user_id = p_user or s.user_id in (select f.friend_id from friends f where f.user_id = p_user));

  select coalesce(jsonb_agg(t order by t.score desc, t.updated_at, t.id), '[]'::jsonb) into top from (
    select s.user_id as id, coalesce(nullif(p.name, ''), 'Player') as name, s.points as score, s.quizzes, s.updated_at,
           p.points as total,
           case when p.last_play_day >= today - 1 then p.day_streak else 0 end as streak
      from scores s join profiles p on p.id = s.user_id
     where s.period = p_period and s.period_key = p_key
       and (p_scope = 'everyone' or s.user_id = p_user or s.user_id in (select f.friend_id from friends f where f.user_id = p_user))
     order by s.points desc, s.updated_at, s.user_id
     limit p_limit
  ) t;

  select jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.name, ''), 'Player'), 'score', my_points, 'quizzes', my_quizzes,
                            'total', p.points, 'rank', my_rank,
                            'streak', case when p.last_play_day >= today - 1 then p.day_streak else 0 end)
    into me from profiles p where p.id = p_user;

  select jsonb_build_object('id', s.user_id, 'name', coalesce(nullif(p.name, ''), 'Player'), 'score', s.points) into next_row
    from scores s join profiles p on p.id = s.user_id
   where s.period = p_period and s.period_key = p_key and s.points > my_points
     and (p_scope = 'everyone' or s.user_id in (select f.friend_id from friends f where f.user_id = p_user))
   order by s.points, s.updated_at desc limit 1;

  select jsonb_build_object('id', s.user_id, 'name', coalesce(nullif(p.name, ''), 'Player'), 'score', s.points) into behind_row
    from scores s join profiles p on p.id = s.user_id
   where s.period = p_period and s.period_key = p_key and s.points < my_points and s.user_id <> p_user
     and (p_scope = 'everyone' or s.user_id in (select f.friend_id from friends f where f.user_id = p_user))
   order by s.points desc, s.updated_at limit 1;

  -- "moved up n places" = last period's final rank minus this period's rank (only if I played in both)
  if has_row and p_prev_key is not null then
    select max(points) into prev_points from scores where user_id = p_user and period = p_period and period_key = p_prev_key;
    if prev_points is not null then
      select 1 + count(*) into prev_rank from scores s
       where s.period = p_period and s.period_key = p_prev_key and s.points > prev_points
         and (p_scope = 'everyone' or s.user_id = p_user or s.user_id in (select f.friend_id from friends f where f.user_id = p_user));
      move := prev_rank - my_rank;
    end if;
  end if;

  return jsonb_build_object('rows', top, 'me', me, 'next', next_row, 'behind', behind_row, 'move', move);
end $$;

/* --------------------------------------------------------- security
   Functions are callable by everyone by default, and Supabase exposes them as public URLs.
   These two must only be callable by the Express server (service role). */
do $$
begin
  revoke all on function finish_round(uuid, uuid, date, text, text, jsonb, text, int, int, int, int, int, jsonb, int) from public;
  revoke all on function get_board(uuid, text, text, text, text, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function finish_round(uuid, uuid, date, text, text, jsonb, text, int, int, int, int, int, jsonb, int) from anon;
    revoke all on function get_board(uuid, text, text, text, text, int) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function finish_round(uuid, uuid, date, text, text, jsonb, text, int, int, int, int, int, jsonb, int) from authenticated;
    revoke all on function get_board(uuid, text, text, text, text, int) from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function finish_round(uuid, uuid, date, text, text, jsonb, text, int, int, int, int, int, jsonb, int) to service_role;
    grant execute on function get_board(uuid, text, text, text, text, int) to service_role;
  end if;
end $$;
