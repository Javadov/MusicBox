// Statistik till adminpanelen – bara med rätt lösenord (miljövariabeln ADMIN_TOKEN i Vercel).
import { db, sameSecret } from './_analytics.js'

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } })

export async function GET(request) {
  const token = process.env.ADMIN_TOKEN
  if (!token) return json({ error: 'ADMIN_TOKEN saknas i Vercel (Settings → Environment Variables).' }, 503)
  if (!sameSecret(request.headers.get('x-admin-token') ?? '', token)) return json({ error: 'Fel lösenord.' }, 401)
  const client = db()
  if (!client) return json({ error: 'SUPABASE_SECRET_KEY saknas i Vercel.' }, 503)

  const days = Math.min(90, Math.max(1, Number(new URL(request.url).searchParams.get('days')) || 1))
  const since = new Date(Date.now() - days * 864e5).toISOString()
  const liveSince = new Date(Date.now() - 90_000).toISOString()
  const [stats, live] = await Promise.all([
    client.rpc('admin_stats', { p_since: since }),
    client.from('live_rooms').select('*').gte('updated_at', liveSince).order('updated_at', { ascending: false }),
  ])
  // gamla rum städas bort i förbifarten
  client.from('live_rooms').delete().lt('updated_at', new Date(Date.now() - 864e5).toISOString()).then(() => {})
  const error = stats.error?.message || live.error?.message
  if (error) return json({ error: `Supabase: ${error}. Har du kört supabase/analytics.sql?` }, 500)
  return json({ now: new Date().toISOString(), days, stats: stats.data, live: live.data })
}
