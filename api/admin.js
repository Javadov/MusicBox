// Statistik till adminpanelen – bara med rätt lösenord (miljövariabeln ADMIN_TOKEN i Vercel).
//   GET /api/admin?days=7          → översikt (online nu, rum, spelare, matcher, statistik)
//   GET /api/admin?device=<id>     → en telefons tidslinje (alla händelser) och matcher
import { db, sameSecret } from './_analytics.js'

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } })

/** "Online nu": appen öppen och hörts av inom den här tiden (appen pingar var 45:e sekund) */
const ONLINE_MS = 100_000

export async function GET(request) {
  const token = process.env.ADMIN_TOKEN
  if (!token) return json({ error: 'ADMIN_TOKEN saknas i Vercel (Settings → Environment Variables).' }, 503)
  if (!sameSecret(request.headers.get('x-admin-token') ?? '', token)) return json({ error: 'Fel lösenord.' }, 401)
  const client = db()
  if (!client) return json({ error: 'SUPABASE_SECRET_KEY saknas i Vercel.' }, 503)

  const params = new URL(request.url).searchParams
  const device = params.get('device')
  if (device) return person(client, device.slice(0, 32))

  const days = Math.min(90, Math.max(1, Number(params.get('days')) || 1))
  const since = new Date(Date.now() - days * 864e5).toISOString()
  const liveSince = new Date(Date.now() - 90_000).toISOString()
  const onlineSince = new Date(Date.now() - ONLINE_MS).toISOString()
  const [stats, live, online, people, fresh, matches, matchInfo] = await Promise.all([
    client.rpc('admin_stats', { p_since: since }),
    client.from('live_rooms').select('*').gte('updated_at', liveSince).order('updated_at', { ascending: false }),
    client.from('devices').select('*').eq('active', true).gte('last_seen', onlineSince).order('last_seen', { ascending: false }),
    client.from('devices').select('*').gte('last_seen', since).order('last_seen', { ascending: false }).limit(300),
    client.from('devices').select('device', { count: 'exact', head: true }).gte('first_seen', since),
    recentMatches(client, since).catch((e) => ({ error: String(e?.message ?? e) })),
    matchesInfo(client),
  ])
  // gamla rum städas bort i förbifarten
  client.from('live_rooms').delete().lt('updated_at', new Date(Date.now() - 864e5).toISOString()).then(() => {})
  const error = stats.error?.message || live.error?.message || online.error?.message || people.error?.message
  if (error) return json({ error: `Supabase: ${error}. Har du kört supabase/analytics.sql (nya versionen)?` }, 500)
  return json({
    now: new Date().toISOString(), days, stats: stats.data, live: live.data, online: online.data,
    people: people.data, newDevices: fresh.count ?? 0,
    matches: Array.isArray(matches) ? matches : [], matchesError: Array.isArray(matches) ? null : matches.error,
    matchInfo,
  })
}

/** Hur många matcher som finns sparade totalt och när den senaste spelades (felsökning när listan är tom) */
async function matchesInfo(client) {
  const [count, last] = await Promise.all([
    client.from('matches').select('id', { count: 'exact', head: true }),
    client.from('matches').select('finished_at').order('finished_at', { ascending: false }).limit(1).maybeSingle(),
  ])
  if (count.error) return { error: count.error.message }
  return { total: count.count ?? 0, last: last.data?.finished_at ?? null }
}

/** Spelade matcher med alla spelare (från kontotabellerna – tom om accounts.sql inte körts) */
async function recentMatches(client, since, userId) {
  let ids = null
  if (userId) {
    const mine = await client.from('match_players').select('match_id').eq('user_id', userId).limit(100)
    ids = (mine.data ?? []).map((r) => r.match_id)
    if (!ids.length) return []
  }
  let q = client.from('matches').select('id, room, list, songs, players, finished_at').order('finished_at', { ascending: false }).limit(60)
  q = ids ? q.in('id', ids) : q.gte('finished_at', since)
  const m = await q
  if (m.error) throw new Error(m.error.message)
  if (!m.data?.length) return []
  const rows = await client
    .from('match_players')
    .select('match_id, pid, user_id, name, total, place, exact, team, team_place')
    .in('match_id', m.data.map((x) => x.id))
  if (rows.error) throw new Error(rows.error.message)
  const userIds = [...new Set((rows.data ?? []).map((r) => r.user_id).filter(Boolean))]
  const [profiles, devs] = userIds.length
    ? await Promise.all([
        client.from('profiles').select('id, avatar, registered, friend_code').in('id', userIds),
        client.from('devices').select('device, user_id, country, city').in('user_id', userIds),
      ])
    : [{ data: [] }, { data: [] }]
  const prof = new Map((profiles.data ?? []).map((p) => [p.id, p]))
  const dev = new Map((devs.data ?? []).map((d) => [d.user_id, d]))
  return m.data.map((match) => ({
    ...match,
    rows: (rows.data ?? [])
      .filter((r) => r.match_id === match.id)
      .sort((a, b) => (a.place ?? 99) - (b.place ?? 99))
      .map((r) => {
        const p = r.user_id ? prof.get(r.user_id) : null
        const d = r.user_id ? dev.get(r.user_id) : null
        return {
          name: r.name, total: r.total, place: r.place, exact: r.exact, team: r.team, teamPlace: r.team_place,
          avatar: p?.avatar ?? null, registered: !!p?.registered, code: p?.friend_code ?? null,
          device: d?.device ?? null, country: d?.country ?? null, city: d?.city ?? null,
        }
      }),
  }))
}

/** En telefons hela tidslinje */
async function person(client, device) {
  const [d, events] = await Promise.all([
    client.from('devices').select('*').eq('device', device).maybeSingle(),
    client.from('events').select('at, type, room, country, name, data').eq('device', device).order('at', { ascending: false }).limit(400),
  ])
  if (d.error || events.error) return json({ error: `Supabase: ${d.error?.message || events.error?.message}` }, 500)
  const matches = d.data?.user_id ? await recentMatches(client, null, d.data.user_id).catch(() => []) : []
  return json({ device: d.data, events: events.data, matches })
}
