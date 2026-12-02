// Statistik till adminpanelen. Spelarna märker inget: händelser samlas i en kö och skickas
// i omgångar i bakgrunden. Med varje omgång följer "vem" (alias, avatar, konto-id) och var i appen
// telefonen är – så syns vem som är online just nu. Landet läggs till av servern (Vercel), inte appen.
import { APP_VERSION } from './version'
import { isInAppBrowser, isIOS, isStandalone } from './install'

const ENDPOINT = '/api/track'
const FLUSH_MS = 8000
const enabled = typeof window !== 'undefined' && !import.meta.env.DEV && import.meta.env.MODE !== 'test'

function deviceId(): string {
  try {
    let id = localStorage.getItem('ag-device')
    if (!id) {
      id = Math.random().toString(36).slice(2, 12)
      localStorage.setItem('ag-device', id)
    }
    return id
  } catch {
    return 'anon'
  }
}

const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
export const os = isIOS ? 'ios' : /Android/i.test(ua) ? 'android' : 'desktop'

export interface RosterEntry { id: string; name: string; avatar?: string; online: boolean; total?: number; team?: string }
type Event = {
  type: string; at: number; room?: string; data: Record<string, string | number | boolean | undefined>
  /** bara värdens rapport om rummet (heartbeat): vilka som är med */
  roster?: RosterEntry[]
}
let queue: Event[] = []
let timer: ReturnType<typeof setTimeout> | undefined

/** Registrera en händelse. `room` är rumskoden (om det finns en). */
export function track(type: string, data: Event['data'] = {}, room?: string, roster?: RosterEntry[]) {
  if (!enabled) return
  queue.push({ type, at: Date.now(), room, data: { os, ...data }, ...(roster ? { roster } : {}) })
  if (queue.length >= 20) flush()
  else if (!timer) timer = setTimeout(flush, FLUSH_MS)
}

/** Vem som använder telefonen och var i appen den är – följer med varje omgång till servern */
export interface Who {
  name?: string
  avatar?: string
  uid?: string
  registered?: boolean
  view?: string
  room?: string | null
}
const who: Who = {}
export function setWho(w: Who) {
  const before = JSON.stringify(who)
  Object.assign(who, w)
  // byte av vy eller rum syns direkt i "Online nu"
  if (enabled && JSON.stringify(who) !== before && ('view' in w || 'room' in w)) ping()
}

/** Skicka kön nu (även när sidan stängs – sendBeacon överlever det). */
export function flush() {
  clearTimeout(timer)
  timer = undefined
  if (!queue.length) return
  const body = JSON.stringify({
    device: deviceId(), events: queue,
    who: { ...who, os, standalone: isStandalone(), lang: document.documentElement.lang || undefined, v: APP_VERSION },
  })
  queue = []
  try {
    if (navigator.sendBeacon?.(ENDPOINT, body)) return
  } catch {
    /* prova fetch */
  }
  fetch(ENDPOINT, { method: 'POST', body, keepalive: true }).catch(() => {})
}

/** "Jag är här" – uppdaterar bara Online nu, sparas inte som händelse */
function ping() {
  if (document.visibilityState !== 'visible') return
  track('ping')
  flush()
}

if (enabled) {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      track('hidden') // appen lades undan → syns inte längre som online
      flush()
    } else ping()
  })
  window.addEventListener('pagehide', flush)
  setInterval(ping, 45_000)
}

/** Grundinfo när appen öppnas */
export function trackOpen(lang: string, ref?: string | null) {
  track('app_open', { standalone: isStandalone(), inApp: isInAppBrowser, lang, v: APP_VERSION, ...(ref ? { ref } : {}) })
}
