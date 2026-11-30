// Sparar en spelad match. Värden rapporterar allas poäng, varje spelare kopplar sin egen rad till sitt konto.
import { session, json, ensureProfile, cleanName } from './_account.js'

const TEAMS = new Set(['blue', 'red', 'green', 'yellow', 'purple', 'orange', 'pink', 'teal'])
const MAX_PER_SONG = 300 // 100 + 50 bonus, dubbla poäng → 300
const int = (v, max) => (Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : null)
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null)

export async function POST(request) {
  const { client, user, error } = await session(request)
  if (error) return error
  let body
  try {
    body = await request.json()
  } catch {
    return json({ error: 'bad_json' }, 400)
  }
  const id = str(body?.id, 40)
  const pid = str(body?.pid, 40)
  const songs = int(body?.songs, 200)
  if (!id || !/^\d{4}-\d{10,14}$/.test(id) || !pid || !songs) return json({ error: 'bad_input' }, 400)
  await ensureProfile(client, user, cleanName(body?.name))

  const match = { id, room: str(body.room, 8), list: str(body.list, 24), songs }
  if (body.host && Array.isArray(body.players)) {
    // Värden: allas poäng (rimlighetskontroll – ingen kan få mer än max per låt)
    const rows = body.players.slice(0, 30).map((p) => ({
      match_id: id,
      pid: str(p?.pid, 40),
      name: cleanName(p?.name),
      total: int(p?.total, songs * MAX_PER_SONG),
      place: int(p?.place, 30),
      exact: int(p?.exact, songs),
      close: int(p?.close, songs),
      guessed: int(p?.guessed, songs),
      sum_diff: int(p?.sumDiff, songs * 100),
      best_streak: int(p?.bestStreak, songs),
      team: TEAMS.has(p?.team) ? p.team : null,
      team_place: int(p?.teamPlace, 8),
    })).filter((r) => r.pid)
    const m = await client.from('matches').upsert({ ...match, players: rows.length, host: user.id })
    if (m.error) return json({ error: m.error.message }, 500)
    const r = await client.from('match_players').upsert(rows)
    if (r.error) return json({ error: r.error.message }, 500)
  } else {
    await client.from('matches').upsert(match, { onConflict: 'id', ignoreDuplicates: true })
  }
  // Koppla den egna raden till kontot – bara om ingen annan redan gjort anspråk på den
  const { data: mine } = await client.from('match_players').select('user_id').eq('match_id', id).eq('pid', pid).maybeSingle()
  if (!mine) {
    await client.from('match_players').insert({ match_id: id, pid, user_id: user.id, name: cleanName(body?.name) })
  } else if (!mine.user_id) {
    await client.from('match_players').update({ user_id: user.id }).eq('match_id', id).eq('pid', pid)
  }
  return json({ ok: true })
}
