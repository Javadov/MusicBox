// Topplistor: veckans bästa (registrerade spelare) och vänner.
import { session, json, weekStart } from './_account.js'

export async function GET(request) {
  const { client, user, error } = await session(request)
  if (error) return error
  const scope = new URL(request.url).searchParams.get('scope') === 'friends' ? 'friends' : 'week'
  let ids = null
  if (scope === 'friends') {
    const { data } = await client.from('follows').select('friend_id').eq('user_id', user.id)
    ids = [user.id, ...(data ?? []).map((f) => f.friend_id)]
  }
  const { data, error: e } = await client.rpc('leaderboard', { p_since: weekStart(), p_ids: ids, p_limit: 50 })
  if (e) return json({ error: `${e.message} – har du kört supabase/accounts.sql?` }, 500)
  return json({ scope, since: weekStart(), rows: (data ?? []).map((r) => ({ ...r, me: r.user_id === user.id })) })
}
