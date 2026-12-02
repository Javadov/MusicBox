// Delad logik för /api/track och /api/admin (filer som börjar med _ blir inga egna adresser på Vercel).
import { createClient } from '@supabase/supabase-js'

/** Händelser appen får skicka – allt annat ignoreras. */
export const EVENT_TYPES = new Set([
  'app_open', 'install', 'room_created', 'room_joined', 'join_failed', 'game_started', 'game_finished',
  'left', 'error', 'audio_blocked', 'reconnect', 'resumed', 'outdated', 'token', 'local_started', 'local_finished',
  'heartbeat', 'ping', 'hidden', 'view', 'tilt', 'timeline_drag', 'avatar_set', 'renamed', 'profile', 'profile_tab',
  'board', 'match_saved', 'invite', 'share_result', 'daily_started', 'daily_finished', 'daily_share', 'daily_saved', 'push', 'push_open', 'login_start', 'login', 'otp_sent', 'otp_failed', 'logout', 'keep_playing',
])
/** Händelser som bara uppdaterar "Online nu" / live-rummen och inte sparas i historiken */
export const PRESENCE_ONLY = new Set(['ping', 'heartbeat', 'hidden'])
const VIEWS = new Set(['home', 'host', 'join', 'profile', 'local', 'daily'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_EVENTS = 40
const str = (v, max = 64) => (typeof v === 'string' ? v.slice(0, max) : null)

/** Rensar och begränsar det appen skickar (ingen litar på klienten). */
export function cleanBatch(body) {
  const device = str(body?.device, 32)
  const list = Array.isArray(body?.events) ? body.events.slice(0, MAX_EVENTS) : []
  const events = []
  for (const e of list) {
    if (!e || !EVENT_TYPES.has(e.type)) continue
    const data = {}
    if (e.data && typeof e.data === 'object') {
      for (const [k, v] of Object.entries(e.data).slice(0, 20)) {
        if (typeof v === 'number' && Number.isFinite(v)) data[str(k, 24)] = v
        else if (typeof v === 'boolean') data[str(k, 24)] = v
        else if (typeof v === 'string') data[str(k, 24)] = v.slice(0, 80)
      }
    }
    const at = typeof e.at === 'number' && Math.abs(Date.now() - e.at) < 864e5 ? new Date(e.at).toISOString() : new Date().toISOString()
    const row = { type: e.type, room: str(e.room, 8), device, data, at }
    if (e.type === 'heartbeat' && Array.isArray(e.roster)) row.roster = cleanRoster(e.roster)
    events.push(row)
  }
  return events
}

/** Värdens lista över spelarna i rummet */
function cleanRoster(list) {
  return list.slice(0, 30).filter((p) => p && typeof p === 'object').map((p) => ({
    id: str(p.id, 40), name: str(p.name, 24), avatar: str(p.avatar, 8), online: p.online === true,
    total: typeof p.total === 'number' && Number.isFinite(p.total) ? Math.round(p.total) : null, team: str(p.team, 12),
  }))
}

/** Vem som använder telefonen (skickas med varje omgång) */
export function cleanWho(w) {
  if (!w || typeof w !== 'object') return {}
  const out = {
    name: str(w.name, 24)?.trim() || null, avatar: str(w.avatar, 8), uid: typeof w.uid === 'string' && UUID.test(w.uid) ? w.uid : null,
    registered: typeof w.registered === 'boolean' ? w.registered : null, view: VIEWS.has(w.view) ? w.view : null,
    os: str(w.os, 12), standalone: typeof w.standalone === 'boolean' ? w.standalone : null, lang: str(w.lang, 5), v: str(w.v, 20),
  }
  // rummet: null = har lämnat, saknas = oförändrat
  if ('room' in w) out.room = typeof w.room === 'string' && /^\d{3,8}$/.test(w.room) ? w.room : null
  return out
}

/** Land, region och stad från Vercel (utifrån IP – själva adressen sparas inte) */
export function place(request) {
  const h = (k) => {
    const v = request.headers.get(k)
    if (!v) return null
    try { return decodeURIComponent(v).slice(0, 48) } catch { return v.slice(0, 48) }
  }
  return { country: h('x-vercel-ip-country'), region: h('x-vercel-ip-country-region'), city: h('x-vercel-ip-city') }
}

export function db() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

/** Jämför lösenord utan att läcka hur många tecken som stämde. */
export function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
