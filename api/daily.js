// Dagens 5 låtar: spara resultatet (första gäller) och hämta dagens topplista.
//   POST /api/daily  { day, score, grid, name, avatar }
//   GET  /api/daily?day=N  → { top, friends, me, count }
import { session, json, ensureProfile, cleanName } from './_account.js'

const MAX = 500
/** Dag 1 = 2 december 2026 (samma som appen) – telefonens datum kan skilja en dag mot servern */
const today = () => Math.floor((Date.now() - Date.UTC(2026, 11, 2)) / 864e5) + 1

export async function POST(request) {
  const { client, user, error } = await session(request)
  if (error) return error
  let body
  try {
    body = await request.json()
  } catch {
    return json({ error: 'bad_json' }, 400)
  }
  const day = Number(body?.day)
  const score = Number(body?.score)
  const grid = typeof body?.grid === 'string' ? body.grid : ''
  if (!Number.isInteger(day) || Math.abs(day - today()) > 1) return json({ error: 'bad_day' }, 400)
  if (!Number.isInteger(score) || score < 0 || score > MAX || !/^[0-4x]{5}$/.test(grid)) return json({ error: 'bad_input' }, 400)
  const profile = await ensureProfile(client, user, cleanName(body?.name))
  const avatar = typeof body?.avatar === 'string' ? body.avatar.slice(0, 8) : null
  const { error: e } = await client.from('daily_results').upsert(
    { day, user_id: user.id, name: cleanName(body?.name) ?? profile.name ?? null, avatar: avatar ?? profile.avatar ?? null, score, grid },
    { onConflict: 'day,user_id', ignoreDuplicates: true },
  )
  if (e) return json({ error: e.message }, 500)
  return json({ ok: true })
}

export async function GET(request) {
  const { client, user, error } = await session(request)
  if (error) return error
  const day = Number(new URL(request.url).searchParams.get('day')) || today()
  const cols = 'user_id, name, avatar, score, grid'
  const [top, count, mine, follows] = await Promise.all([
    client.from('daily_results').select(cols).eq('day', day).order('score', { ascending: false }).order('created_at').limit(20),
    client.from('daily_results').select('user_id', { count: 'exact', head: true }).eq('day', day),
    client.from('daily_results').select(cols).eq('day', day).eq('user_id', user.id).maybeSingle(),
    client.from('follows').select('friend_id').eq('user_id', user.id),
  ])
  const err = top.error || count.error || mine.error
  if (err) return json({ error: err.message }, 500)
  const ids = (follows.data ?? []).map((f) => f.friend_id)
  const friends = ids.length
    ? (await client.from('daily_results').select(cols).eq('day', day).in('user_id', ids).order('score', { ascending: false })).data ?? []
    : []
  let me = null
  if (mine.data) {
    const better = await client.from('daily_results').select('user_id', { count: 'exact', head: true }).eq('day', day).gt('score', mine.data.score)
    me = { ...mine.data, place: (better.count ?? 0) + 1 }
  }
  const mark = (r) => ({ ...r, me: r.user_id === user.id })
  return json({ day, top: (top.data ?? []).map(mark), friends: friends.map(mark), me, count: count.count ?? 0 })
}
