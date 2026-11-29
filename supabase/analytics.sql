-- Statistik för adminpanelen (/admin.html).
-- Kör EN gång i Supabase: Dashboard → SQL Editor → New query → klistra in → Run.
-- Spelarna märker inget: appen skickar anonyma händelser via /api/track (inga namn sparas).
-- Bara servern (secret key) kan läsa och skriva – RLS är på utan regler för vanliga användare.

-- Händelser: appen öppnades, rum skapat, match startad/avslutad, lämnade tidigt, fel …
create table if not exists public.events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  type text not null,
  room text,
  device text,              -- slumpat id per telefon (anonymt)
  data jsonb not null default '{}'::jsonb
);
create index if not exists events_at_idx on public.events (at desc);
create index if not exists events_type_at_idx on public.events (type, at desc);

-- Rum som spelas just nu: värdens telefon rapporterar var 30:e sekund
create table if not exists public.live_rooms (
  room text primary key,
  updated_at timestamptz not null default now(),
  phase text,
  round int,
  total int,
  players int,
  online int,
  list text,
  lang text,
  v text
);

alter table public.events enable row level security;
alter table public.live_rooms enable row level security;
revoke all on public.events, public.live_rooms from anon, authenticated;
-- Nyare Supabase-projekt delar inte nya tabeller med API:et automatiskt – ge servern (secret key) rätt uttryckligen
grant usage on schema public to service_role;
grant select, insert, update, delete on public.events, public.live_rooms to service_role;
grant usage, select on all sequences in schema public to service_role;

-- All statistik för en period i ett anrop (används av /api/admin)
create or replace function public.admin_stats(p_since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with e as (select * from public.events where at >= p_since),
  dist as (
    -- fördelningar: nyckel → antal (unika telefoner för app_open, annars händelser)
    select 'os' as k, coalesce(data->>'os', '?') as v, count(distinct device) as n from e where type = 'app_open' group by 2
    union all select 'app', case when (data->>'standalone')::boolean then 'app' else 'browser' end, count(distinct device) from e where type = 'app_open' group by 2
    union all select 'lang', coalesce(data->>'lang', '?'), count(distinct device) from e where type = 'app_open' group by 2
    union all select 'version', coalesce(data->>'v', '?'), count(distinct device) from e where type = 'app_open' group by 2
    union all select 'list', coalesce(data->>'list', '?'), count(*) from e where type = 'game_started' group by 2
    union all select 'token', coalesce(data->>'kind', '?'), count(*) from e where type = 'token' group by 2
    union all select 'error', coalesce(data->>'key', type), count(*) from e where type in ('error', 'join_failed', 'audio_blocked', 'outdated') group by 2
    union all select 'errorOs', coalesce(data->>'os', '?'), count(*) from e where type in ('error', 'join_failed', 'audio_blocked') group by 2
    union all select 'leftPhase', coalesce(data->>'phase', '?'), count(*) from e where type = 'left' group by 2
    union all select 'install', coalesce(data->>'kind', '?'), count(*) from e where type = 'install' group by 2
  )
  select jsonb_build_object(
    'since', p_since,
    'devices', (select count(distinct device) from e),
    'counts', coalesce((select jsonb_object_agg(type, n) from (select type, count(*) as n from e group by type) c), '{}'::jsonb),
    'dist', coalesce((
      select jsonb_object_agg(k, vals) from (
        select k, jsonb_object_agg(v, n) as vals from dist group by k
      ) d
    ), '{}'::jsonb),
    'games', (
      select jsonb_build_object(
        'avgPlayers', round(avg((data->>'players')::numeric) filter (where type = 'game_started'), 1),
        'avgSongs', round(avg((data->>'total')::numeric) filter (where type = 'game_started'), 1),
        'avgMinutes', round(avg((data->>'durationSec')::numeric / 60) filter (where type = 'game_finished'), 1)
      ) from e
    ),
    'perDay', coalesce((
      select jsonb_agg(x order by x.day) from (
        select to_char(date_trunc('day', at), 'YYYY-MM-DD') as day,
               count(distinct device) as devices,
               count(*) filter (where type = 'game_started') as games,
               count(*) filter (where type = 'game_finished') as finished,
               count(*) filter (where type in ('error', 'join_failed', 'audio_blocked')) as problems
        from e group by 1
      ) x
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(r) from (select at, type, room, data from e order by at desc limit 60) r
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.admin_stats(timestamptz) from public, anon, authenticated;
grant execute on function public.admin_stats(timestamptz) to service_role;
