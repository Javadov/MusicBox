// Delad logik för /api/track och /api/admin (filer som börjar med _ blir inga egna adresser på Vercel).
import { createClient } from '@supabase/supabase-js'

/** Händelser appen får skicka – allt annat ignoreras. */
export const EVENT_TYPES = new Set([
  'app_open', 'install', 'room_created', 'room_joined', 'join_failed', 'game_started', 'game_finished',
  'left', 'error', 'audio_blocked', 'reconnect', 'resumed', 'outdated', 'token', 'local_started', 'local_finished',
  'heartbeat',
])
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
    events.push({ type: e.type, room: str(e.room, 8), device, data, at })
  }
  return events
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
