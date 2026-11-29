// Installera appen på hemskärmen (PWA).
// Android/Chrome: webbläsaren skickar 'beforeinstallprompt' – då kan vi visa sin egen installationsruta.
// iPhone/Safari: går inte att trigga från en sida, där visar vi en kort instruktion i stället.
import { ref } from 'vue'

interface InstallEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export const installEvent = ref<InstallEvent | null>(null)

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // vi visar vår egen knapp i stället för webbläsarens banner
    installEvent.value = e as InstallEvent
  })
  window.addEventListener('appinstalled', () => (installEvent.value = null))
}

export async function promptInstall(): Promise<boolean> {
  const e = installEvent.value
  if (!e) return false
  await e.prompt()
  const { outcome } = await e.userChoice
  installEvent.value = null
  return outcome === 'accepted'
}

const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
/** Körs redan som installerad app? */
export const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true)
/** iPhone/iPad (även iPad som utger sig för att vara Mac) */
export const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)
/** Inbyggd webbläsare i t.ex. Instagram/Facebook/Messenger – där går det inte att installera */
export const isInAppBrowser = /FBAN|FBAV|Instagram|Messenger|Line\/|Snapchat|TikTok/i.test(ua)

const DISMISS_KEY = 'ag-install-dismissed'
const DISMISS_DAYS = 7
export function wasDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY))
    return !!at && Date.now() - at < DISMISS_DAYS * 864e5
  } catch {
    return false
  }
}
export function dismiss() {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()))
  } catch {
    /* ingen lagring */
  }
}

/** Hämta senaste versionen av appen och ladda om (om telefonen har en äldre version än värden). */
export async function forceUpdate() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    await reg?.update()
  } catch {
    /* ladda om ändå */
  }
  location.reload()
}
