-- Quizbolt database schema (Part 1)
-- Paste this whole file into Supabase > SQL Editor > New query > Run.
-- Safe to run more than once: every statement uses "if not exists" or "or replace".

-- Needed for fast "contains" search on question text (the Categories page search box).
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

/* ---------------------------------------------------------------- catalog */

create table if not exists categories (
  slug   text primary key,                 -- "science", "math" ...
  name   text not null unique,             -- "Science": what the frontend sends as `category`
  emoji  text not null,
  color  text not null,
  sort   int  not null default 0
);

create table if not exists questions (
  id            text primary key,          -- "science-0": same ids the frontend already uses
  category_slug text not null references categories(slug),
  q             text not null,
  options       jsonb not null,            -- 4 strings, the CORRECT answer is always first
  why           text not null default '',  -- explanation shown after answering
  active        boolean not null default true,  -- hide a question instead of deleting it
  created_at    timestamptz not null default now(),
  constraint options_is_four check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4)
);
create index if not exists questions_category_idx on questions (category_slug) where active;
create index if not exists questions_q_trgm_idx on questions using gin (q extensions.gin_trgm_ops);

/* ----------------------------------------------------------------- people */
-- id = the Supabase Auth user id. The row itself is created in Part 5 (signup trigger).

create table if not exists profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  name          text not null default '',
  prefs         jsonb not null default '{}'::jsonb,   -- questionTime, difficulty, sound, ...
  favorites     text[] not null default '{}',         -- category names
  onboarded     boolean not null default false,
  points        int not null default 0,
  best_points   int not null default 0,
  best_streak   int not null default 0,
  quizzes_today int not null default 0,
  quizzes_day   date,
  unlocked      jsonb not null default '{}'::jsonb,   -- { achievementId: unlockedAtMs }
  last_seen     timestamptz,
  created_at    timestamptz not null default now()
);

/* ----------------------------------------------------------------- rounds */
-- A session is one quiz in progress. It holds the answer key, so it never leaves the server.
-- Old sessions are deleted after ~7 days (Part 8). Finished rounds live on in `rounds`.

create table if not exists sessions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid references auth.users(id) on delete cascade,  -- null = guest
  title          text not null,
  kind           text not null check (kind in ('quick', 'category', 'retry')),
  config         jsonb not null default '{}'::jsonb,
  difficulty     text not null check (difficulty in ('easy', 'medium', 'hard')),
  multiplier     numeric not null,
  time_limit     int not null,
  questions      jsonb not null,           -- [{ id, q, category, options, answer, why }]
  answers        jsonb not null default '{}'::jsonb,  -- { questionId: { picked, spent, grade } }
  streak         int not null default 0,
  best_streak    int not null default 0,
  last_answer_at timestamptz,
  result         jsonb,                    -- filled once, so finishing twice is safe
  started_at     timestamptz not null default now(),
  finished_at    timestamptz
);
create index if not exists sessions_started_idx on sessions (started_at);
create index if not exists sessions_user_idx on sessions (user_id) where user_id is not null;

-- Finished rounds = your `history` entries (same fields the frontend already reads).
create table if not exists rounds (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  session_id  uuid unique,                 -- one round per session, even if finish is retried
  day         date not null,               -- the player's LOCAL day (streaks use it)
  title       text not null,
  kind        text not null,
  config      jsonb,
  difficulty  text not null,
  correct     int not null,
  total       int not null,
  points      int not null,
  best_streak int not null default 0,
  avg_time    int not null default 0,
  cats        jsonb not null default '{}'::jsonb,  -- { "Science": [right, asked] }
  created_at  timestamptz not null default now()
);
create index if not exists rounds_user_idx on rounds (user_id, created_at desc);

/* ------------------------------------------------------------ leaderboard */
-- One row per user per period. week key "2026-W49", month key "2026-12", all-time key "all".

create table if not exists scores (
  user_id    uuid not null references auth.users(id) on delete cascade,
  period     text not null check (period in ('week', 'month', 'all')),
  period_key text not null,
  points     int not null default 0,
  quizzes    int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, period, period_key)
);
create index if not exists scores_board_idx on scores (period, period_key, points desc);

/* ---------------------------------------------------------------- social */

create table if not exists friends (
  user_id    uuid not null references auth.users(id) on delete cascade,
  friend_id  uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);

create table if not exists rooms (
  code       text primary key
             check (code ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$'),  -- same letters as the frontend
  host_id    uuid references auth.users(id) on delete set null,
  host_name  text not null,
  config     jsonb not null,               -- { kind, category?, difficulty }
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '6 hours'
);

create table if not exists room_members (
  room_code  text not null references rooms(code) on delete cascade,
  member_key text not null,                -- user id, or a random id for a guest
  user_id    uuid references auth.users(id) on delete cascade,
  name       text not null,
  initials   text not null,
  color      text,
  joined_at  timestamptz not null default now(),
  primary key (room_code, member_key)
);

/* ---------------------------------------------------------------- security */
-- Row Level Security ON with NO policies = nobody can touch these tables with the public
-- (anon / logged-in) keys. Only the Express server, using the service-role key, can.

alter table categories    enable row level security;
alter table questions     enable row level security;
alter table profiles      enable row level security;
alter table sessions      enable row level security;
alter table rounds        enable row level security;
alter table scores        enable row level security;
alter table friends       enable row level security;
alter table rooms         enable row level security;
alter table room_members  enable row level security;

-- Belt and braces: also remove the table privileges Supabase grants to the public roles.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on all tables in schema public from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on all tables in schema public from authenticated;
  end if;
end $$;
