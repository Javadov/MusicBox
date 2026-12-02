-- Statistik för adminpanelen (/admin.html).
-- Kör i Supabase: Dashboard → SQL Editor → New query → klistra in → Run. Säkert att köra igen.
-- Spelarna märker inget: appen skickar händelser via /api/track med alias, avatar och konto-id.
-- Landet (och staden) kommer från Vercel utifrån IP-adressen – själva IP-adressen sparas aldrig.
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

-- Tillägg: vem och varifrån (säkra att köra igen)
alter table public.events add column if not exists country text;
alter table public.events add column if not exists name text;
alter table public.events add column if not exists user_id uuid;
create index if not exists events_device_at_idx on public.events (device, at desc);
alter table public.live_rooms add column if not exists roster jsonb;   -- vilka som är i rummet
alter table public.live_rooms add column if not exists country text;   -- värdens land
alter table public.live_rooms add column if not exists team_mode text;

-- En rad per telefon: senast sedd, var i appen, vem, varifrån. "Online nu" = aktiv och sedd nyss.
create table if not exists public.devices (
  device text primary key,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  active boolean not null default true,   -- false när appen lagts undan
  sessions int not null default 0,        -- antal gånger appen öppnats
  events int not null default 0,
  user_id uuid,
  name text,
  avatar text,
  registered boolean,
  country text,
  region text,
  city text,
  os text,
  standalone boolean,
  lang text,
  v text,
  view text,                              -- home / host / join / profile
  room text                               -- rummet telefonen är i just nu
);
create index if not exists devices_last_idx on public.devices (last_seen desc);

-- Uppdaterar telefonens rad (anropas av /api/track vid varje omgång händelser)
create or replace function public.touch_device(p jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.devices as d (device, last_seen, active, sessions, events, user_id, name, avatar, registered,
                                   country, region, city, os, standalone, lang, v, view, room)
  values (p->>'device', now(), coalesce((p->>'active')::boolean, true), coalesce((p->>'opens')::int, 0),
          coalesce((p->>'events')::int, 0), (p->>'uid')::uuid, p->>'name', p->>'avatar', (p->>'registered')::boolean,
          p->>'country', p->>'region', p->>'city', p->>'os', (p->>'standalone')::boolean, p->>'lang', p->>'v',
          p->>'view', p->>'room')
  on conflict (device) do update set
    last_seen = now(),
    active = excluded.active,
    sessions = d.sessions + excluded.sessions,
    events = d.events + excluded.events,
    user_id = coalesce(excluded.user_id, d.user_id),
    name = coalesce(excluded.name, d.name),
    avatar = coalesce(excluded.avatar, d.avatar),
    registered = coalesce(excluded.registered, d.registered),
    country = coalesce(excluded.country, d.country),
    region = coalesce(excluded.region, d.region),
    city = coalesce(excluded.city, d.city),
    os = coalesce(excluded.os, d.os),
    standalone = coalesce(excluded.standalone, d.standalone),
    lang = coalesce(excluded.lang, d.lang),
    v = coalesce(excluded.v, d.v),
    view = coalesce(excluded.view, d.view),
    room = case when p ? 'room' then excluded.room else d.room end;
$$;
revoke all on function public.touch_device(jsonb) from public, anon, authenticated;
grant execute on function public.touch_device(jsonb) to service_role;

alter table public.events enable row level security;
alter table public.live_rooms enable row level security;
alter table public.devices enable row level security;
revoke all on public.events, public.live_rooms, public.devices from anon, authenticated;
-- Nyare Supabase-projekt delar inte nya tabeller med API:et automatiskt – ge servern (secret key) rätt uttryckligen
grant usage on schema public to service_role;
grant select, insert, update, delete on public.events, public.live_rooms, public.devices to service_role;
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
    union all select 'country', coalesce(country, '?'), count(distinct device) from e group by 2
    union all select 'view', coalesce(data->>'view', '?'), count(*) from e where type = 'view' group by 2
    union all select 'login', coalesce(type || ':' || coalesce(data->>'method', data->>'type', data->>'step'), type), count(*)
      from e where type in ('login_start', 'login', 'otp_sent', 'otp_failed', 'keep_playing', 'logout') group by 2
    union all select 'profile', coalesce(data->>'action', '?') || case when (data->>'ok')::boolean is false then ' (fel)' else '' end, count(*)
      from e where type = 'profile' group by 2
    union all select 'ref', coalesce(data->>'ref', 'direct'), count(distinct device) from e where type = 'app_open' group by 2
    union all select 'invite', coalesce(type || ':' || (data->>'method'), type), count(*) from e where type in ('invite', 'share_result') group by 2
    union all select 'joinVia', coalesce(data->>'via', 'typed'), count(*) from e where type = 'room_joined' group by 2
    union all select 'teamMode', coalesce(data->>'teamMode', 'off'), count(*) from e where type = 'game_started' group by 2
  ),
  -- tratt: unika telefoner som kommit så här långt
  funnel as (
    select count(distinct device) filter (where type = 'app_open') as opened,
           count(distinct device) filter (where type in ('room_created', 'room_joined', 'resumed')) as entered,
           count(distinct device) filter (where type = 'game_started') as hosted,
           count(distinct device) filter (where type = 'login') as logged_in
    from e
  )
  select jsonb_build_object(
    'since', p_since,
    'devices', (select count(distinct device) from e),
    'funnel', (select to_jsonb(f) from funnel f),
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
      select jsonb_agg(r) from (select at, type, room, device, name, country, data from e order by at desc limit 150) r
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.admin_stats(timestamptz) from public, anon, authenticated;
grant execute on function public.admin_stats(timestamptz) to service_role;

-- Be API:et läsa in de nya tabellerna direkt (annars: "Could not find the table … in the schema cache")
notify pgrst, 'reload schema';
