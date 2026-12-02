-- Konton, historik, vänner och topplistor för Panoram.
-- Kör i Supabase: Dashboard → SQL Editor → New query → klistra in → Run. Säkert att köra igen.
-- Bara servern (secret key, via /api/*) läser och skriver – RLS är på utan regler för vanliga användare.

-- Profil per konto (även gäster: Supabase ger varje gäst ett anonymt konto)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text,
  friend_code text unique,
  registered boolean not null default false, -- false = gäst (anonymt konto)
  created_at timestamptz not null default now()
);

-- En spelad match (id = rumskod + starttid, samma på alla telefoner i rummet)
create table if not exists public.matches (
  id text primary key,
  room text,
  list text,
  songs int,
  players int,
  host uuid references auth.users(id) on delete set null,
  finished_at timestamptz not null default now()
);
create index if not exists matches_finished_idx on public.matches (finished_at desc);

-- Resultat per spelare. Värden rapporterar poängen, varje spelare kopplar sin rad till sitt konto.
create table if not exists public.match_players (
  match_id text not null references public.matches(id) on delete cascade,
  pid text not null,            -- spelarens id i rummet
  user_id uuid references auth.users(id) on delete set null,
  name text,
  total int,
  place int,
  exact int,                    -- exakt rätt år
  close int,                    -- högst 2 år fel
  guessed int,                  -- antal låtar med en gissning
  sum_diff int,                 -- summa år fel (för snittet)
  best_streak int,              -- flest låtar i rad med högst 2 år fel
  primary key (match_id, pid)
);
create index if not exists match_players_user_idx on public.match_players (user_id);

-- Vänner: den du följer syns i din vänlista och topplista
create table if not exists public.follows (
  user_id uuid not null references auth.users(id) on delete cascade,
  friend_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id)
);

-- Tillägg (avatarer och lagläge) – säkra att köra igen
alter table public.profiles add column if not exists avatar text;
alter table public.match_players add column if not exists team text;      -- lagets färg (lagläge)
alter table public.match_players add column if not exists team_place int; -- lagets placering

alter table public.profiles enable row level security;
alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.follows enable row level security;
revoke all on public.profiles, public.matches, public.match_players, public.follows from anon, authenticated;
grant usage on schema public to service_role;
grant select, insert, update, delete on public.profiles, public.matches, public.match_players, public.follows to service_role;

-- Topplista: poäng sedan p_since. p_ids = bara de här kontona (vänner), annars alla registrerade.
drop function if exists public.leaderboard(timestamptz, uuid[], int); -- returtypen har ändrats (avatar)
create or replace function public.leaderboard(p_since timestamptz, p_ids uuid[] default null, p_limit int default 50)
returns table (user_id uuid, name text, avatar text, points bigint, games bigint, best int)
language sql
stable
security definer
set search_path = public
as $$
  select mp.user_id, coalesce(p.name, max(mp.name)) as name, p.avatar,
         sum(mp.total)::bigint as points, count(*)::bigint as games, max(mp.total) as best
  from public.match_players mp
  join public.matches m on m.id = mp.match_id
  left join public.profiles p on p.id = mp.user_id
  where mp.user_id is not null and mp.total is not null and m.finished_at >= p_since
    and (case when p_ids is null then coalesce(p.registered, false) else mp.user_id = any(p_ids) end)
  group by mp.user_id, p.name, p.avatar
  order by points desc
  limit p_limit;
$$;
revoke all on function public.leaderboard(timestamptz, uuid[], int) from public, anon, authenticated;
grant execute on function public.leaderboard(timestamptz, uuid[], int) to service_role;

-- Dagens 5 låtar: ett resultat per konto och dag (det första gäller)
create table if not exists public.daily_results (
  day int not null,                 -- dag 1 = 2 december 2026
  user_id uuid not null references auth.users(id) on delete cascade,
  name text,
  avatar text,
  score int not null,               -- 0–500
  grid text not null,               -- en kod per låt: 0 exakt, 1 ≤2 år, 2 ≤5, 3 ≤10, 4 mer, x ingen gissning
  created_at timestamptz not null default now(),
  primary key (day, user_id)
);
create index if not exists daily_results_day_score_idx on public.daily_results (day, score desc);
alter table public.daily_results enable row level security;
revoke all on public.daily_results from anon, authenticated;
grant select, insert, update, delete on public.daily_results to service_role;

-- Notiser: en rad per telefon som slagit på notiser (webbpush)
create table if not exists public.push_subscriptions (
  endpoint text primary key,        -- telefonens push-adress (från webbläsaren)
  user_id uuid references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  lang text,
  daily boolean not null default true,   -- "Dagens låtar är här"
  streak boolean not null default true,  -- "Din svit är i fara"
  created_at timestamptz not null default now(),
  last_sent timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;

-- Be API:et läsa in tabellerna direkt (annars: "Could not find the table … in the schema cache")
notify pgrst, 'reload schema';
