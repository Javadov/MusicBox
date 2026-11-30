// Min profil, historik och vänner – och ändringar (namn, vänner, radera kontot).
import { session, json, ensureProfile, cleanName, weekStart } from './_account.js'

export async function GET(request) {
  const { client, user, error } = await session(request)
  if (error) return error
  const profile = await ensureProfile(client, user)
  const [history, follows] = await Promise.all([
    client
      .from('match_players')
      .select('match_id, total, place, exact, close, guessed, sum_diff, best_streak, team, team_place, matches!inner(finished_at, list, songs, players, room)')
      .eq('user_id', user.id)
      .not('total', 'is', null)
      .limit(1000),
    client.from('follows').select('friend_id').eq('user_id', user.id),
  ])
  if (history.error) return json({ error: `${history.error.message} – har du kört supabase/accounts.sql?` }, 500)
  const ids = (follows.data ?? []).map((f) => f.friend_id)
  let friends = []
  if (ids.length) {
    const [names, week] = await Promise.all([
      client.from('profiles').select('id, name, friend_code, avatar').in('id', ids),
      client.rpc('leaderboard', { p_since: weekStart(), p_ids: ids, p_limit: 200 }),
    ])
    const pts = new Map((week.data ?? []).map((r) => [r.user_id, r]))
    friends = (names.data ?? []).map((f) => ({ id: f.id, name: f.name, code: f.friend_code, avatar: f.avatar, week: pts.get(f.id)?.points ?? 0 }))
  }
  const rows = (history.data ?? []).map((r) => ({
    id: r.match_id, at: r.matches.finished_at, list: r.matches.list, songs: r.matches.songs, players: r.matches.players,
    total: r.total, place: r.place, exact: r.exact ?? 0, close: r.close ?? 0, guessed: r.guessed ?? 0,
    sumDiff: r.sum_diff ?? 0, bestStreak: r.best_streak ?? 0, team: r.team, teamPlace: r.team_place,
  }))
  rows.sort((a, b) => (a.at < b.at ? 1 : -1))
  return json({
    profile: { name: profile.name, code: profile.friend_code, avatar: profile.avatar ?? null, registered: !user.is_anonymous, email: user.email ?? null },
    history: rows,
    friends,
  })
}

export async function POST(request) {
  const { client, user, error } = await session(request)
  if (error) return error
  let body
  try {
    body = await request.json()
  } catch {
    return json({ error: 'bad_json' }, 400)
  }
  const profile = await ensureProfile(client, user)
  switch (body?.action) {
    case 'name': {
      const name = cleanName(body.name)
      if (!name) return json({ error: 'bad_name' }, 400)
      await client.from('profiles').update({ name }).eq('id', user.id)
      return json({ ok: true, name })
    }
    case 'avatar': {
      const avatar = typeof body.avatar === 'string' && body.avatar.length <= 8 ? body.avatar : null
      if (!avatar) return json({ error: 'bad_avatar' }, 400)
      await client.from('profiles').update({ avatar }).eq('id', user.id)
      return json({ ok: true, avatar })
    }
    case 'code': {
      // Egen vänkod (som ett användarnamn): 3–16 tecken, bokstäver, siffror och _
      const code = typeof body.code === 'string' ? body.code.trim().replace(/^@/, '').toUpperCase() : ''
      if (!/^[A-Z0-9_]{3,16}$/.test(code)) return json({ error: 'bad_code' }, 400)
      const { error: e } = await client.from('profiles').update({ friend_code: code }).eq('id', user.id)
      if (e) return json({ error: e.code === '23505' ? 'taken' : e.message }, e.code === '23505' ? 409 : 500)
      return json({ ok: true, code })
    }
    case 'follow': {
      const code = typeof body.code === 'string' ? body.code.trim().replace(/^@/, '').toUpperCase() : ''
      const { data: friend } = await client.from('profiles').select('id, name').eq('friend_code', code).maybeSingle()
      if (!friend) return json({ error: 'not_found' }, 404)
      if (friend.id === user.id) return json({ error: 'self' }, 400)
      await client.from('follows').upsert({ user_id: user.id, friend_id: friend.id })
      return json({ ok: true, name: friend.name })
    }
    case 'unfollow': {
      await client.from('follows').delete().eq('user_id', user.id).eq('friend_id', String(body.id ?? ''))
      return json({ ok: true })
    }
    case 'delete': {
      // GDPR: kontot, profilen och vänner tas bort. Matcherna finns kvar för de andra spelarna, utan koppling till dig.
      const { error: e } = await client.auth.admin.deleteUser(user.id)
      if (e) return json({ error: e.message }, 500)
      return json({ ok: true })
    }
    default:
      return json({ error: 'bad_action', profile: profile.id }, 400)
  }
}
