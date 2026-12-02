// Notiser (webbpush). På iPhone fungerar de bara i appen på hemskärmen (iOS 16.4+).
// Tillåtelsen måste frågas efter direkt i ett tryck – därför frågar vi först och hämtar nyckeln sedan.
import { reactive } from 'vue'
import { accessToken } from './auth'
import { isIOS, isStandalone } from './install'
import { locale } from '../i18n'
import { track } from './analytics'

export const pushSupported =
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
/** iPhone i Safari: notiser kräver att appen läggs på hemskärmen */
export const pushNeedsInstall = isIOS && !isStandalone()

export const push = reactive({ on: false, checked: false })

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported) return null
  // ingen service worker (t.ex. lokalt) → ge upp efter en stund i stället för att vänta för evigt
  return Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 4000))])
}

/** Är notiser påslagna på den här telefonen? */
export async function refreshPush() {
  try {
    const reg = await registration()
    const sub = await reg?.pushManager.getSubscription()
    push.on = !!sub && Notification.permission === 'granted'
  } catch {
    push.on = false
  }
  push.checked = true
}

function keyBytes(base64: string): Uint8Array {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

async function api(body: object) {
  const token = await accessToken()
  if (!token) throw new Error('no_account')
  const res = await fetch('/api/push', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`http_${res.status}`)
}

export type PushResult = 'on' | 'denied' | 'install' | 'unsupported' | 'error'

/** Slår på notiser (anropas direkt i ett tryck). */
export async function enablePush(where: string): Promise<PushResult> {
  if (pushNeedsInstall) return 'install'
  if (!pushSupported) return 'unsupported'
  let permission: NotificationPermission
  try {
    permission = await Notification.requestPermission()
  } catch {
    return 'error'
  }
  if (permission !== 'granted') {
    track('push', { action: 'denied', where })
    return 'denied'
  }
  try {
    const reg = await registration()
    if (!reg) return 'unsupported'
    const { key } = await fetch('/api/push').then((r) => r.json())
    if (!key) throw new Error('no_key')
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) as BufferSource }))
    await api({ action: 'subscribe', subscription: sub.toJSON(), lang: locale.value })
    push.on = true
    track('push', { action: 'on', where })
    return 'on'
  } catch (e) {
    track('push', { action: 'error', where, error: e instanceof Error ? e.message : String(e) })
    return 'error'
  }
}

export async function disablePush() {
  try {
    const reg = await registration()
    const sub = await reg?.pushManager.getSubscription()
    if (sub) {
      await api({ action: 'unsubscribe', endpoint: sub.endpoint }).catch(() => {})
      await sub.unsubscribe()
    }
  } catch {
    /* */
  }
  push.on = false
  track('push', { action: 'off' })
}
