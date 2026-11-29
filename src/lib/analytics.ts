// Anonym statistik till adminpanelen. Spelarna märker inget: händelser samlas i en kö och skickas
// i omgångar i bakgrunden. Inga namn skickas – bara ett slumpat id per telefon.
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

type Event = { type: string; at: number; room?: string; data: Record<string, string | number | boolean | undefined> }
let queue: Event[] = []
let timer: ReturnType<typeof setTimeout> | undefined

/** Registrera en händelse. `room` är rumskoden (om det finns en). */
export function track(type: string, data: Event['data'] = {}, room?: string) {
  if (!enabled) return
  queue.push({ type, at: Date.now(), room, data: { os, ...data } })
  if (queue.length >= 20) flush()
  else if (!timer) timer = setTimeout(flush, FLUSH_MS)
}

/** Skicka kön nu (även när sidan stängs – sendBeacon överlever det). */
export function flush() {
  clearTimeout(timer)
  timer = undefined
  if (!queue.length) return
  const body = JSON.stringify({ device: deviceId(), events: queue })
  queue = []
  try {
    if (navigator.sendBeacon?.(ENDPOINT, body)) return
  } catch {
    /* prova fetch */
  }
  fetch(ENDPOINT, { method: 'POST', body, keepalive: true }).catch(() => {})
}

if (enabled) {
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush())
  window.addEventListener('pagehide', flush)
}

/** Grundinfo när appen öppnas */
export function trackOpen(lang: string) {
  track('app_open', { standalone: isStandalone(), inApp: isInAppBrowser, lang, v: APP_VERSION })
}
