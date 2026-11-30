// Delad logik för konton (/api/match, /api/me, /api/leaderboard). Filer som börjar med _ blir inga egna adresser.
import { db } from './_analytics.js'

export const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

/** Kontot bakom anropet (Supabase-token i Authorization-huvudet) – går inte att förfalska. */
export async function session(request) {
  const client = db()
  if (!client) return { error: json({ error: 'not_configured' }, 503) }
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return { error: json({ error: 'no_token' }, 401) }
  const { data, error } = await client.auth.getUser(token)
  if (error || !data?.user) return { error: json({ error: 'bad_token' }, 401) }
  return { client, user: data.user }
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // inga lättförväxlade tecken
const newCode = () => Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('')

export const cleanName = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, 16) : '') || null

/** Profilen finns alltid (skapas första gången) och vet om kontot är registrerat eller gäst. */
export async function ensureProfile(client, user, name) {
  const registered = !user.is_anonymous
  const { data } = await client.from('profiles').select('*').eq('id', user.id).maybeSingle()
  if (data) {
    const patch = {}
    if (data.registered !== registered) patch.registered = registered
    if (!data.name && name) patch.name = name
    if (Object.keys(patch).length) await client.from('profiles').update(patch).eq('id', user.id)
    return { ...data, ...patch }
  }
  for (let i = 0; i < 5; i++) {
    const row = { id: user.id, name: name || null, friend_code: newCode(), registered }
    const { error } = await client.from('profiles').insert(row)
    if (!error) return row
    if (error.code !== '23505') break // krock i vänkoden → försök igen
    const again = await client.from('profiles').select('*').eq('id', user.id).maybeSingle()
    if (again.data) return again.data
  }
  return { id: user.id, name, friend_code: null, registered }
}

/** Måndag 00:00 (UTC) den här veckan */
export function weekStart(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString()
}
