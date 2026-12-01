// Konton med Supabase Auth.
// Alla spelar som gäst utan att märka något: appen skapar tyst ett anonymt konto (historiken sparas direkt).
// "Logga in" lägger till Google/Apple/e-post på SAMMA konto – historiken följer med.
import { computed, reactive } from 'vue'
import type { Provider, User } from '@supabase/supabase-js'
import { supabase } from './room'
import { locale } from '../i18n'
import { track } from './analytics'

/** Sparad session (läses direkt vid start, så att appen vet om man är inloggad innan nätet svarat) */
function cachedUser(): User | null {
  try {
    const url = String(import.meta.env.VITE_SUPABASE_URL ?? import.meta.env.NEXT_PUBLIC_SUPABASE_URL ?? '')
    const ref = new URL(url).hostname.split('.')[0]
    return (JSON.parse(localStorage.getItem(`sb-${ref}-auth-token`) ?? 'null')?.user as User) ?? null
  } catch {
    return null
  }
}
export const auth = reactive({ ready: false, user: cachedUser() })
/** Gäst = inget konto eller ett anonymt konto */
export const isGuest = computed(() => !auth.user || !!auth.user.is_anonymous)
export const accountsOn = !!supabase

/** Inloggningssätt som är påslagna i Supabase (Apple kräver ett betalt Apple-utvecklarkonto). */
export const providers: ('google' | 'apple')[] = String(import.meta.env.NEXT_PUBLIC_AUTH_PROVIDERS ?? 'google')
  .split(',').map((s) => s.trim()).filter((s): s is 'google' | 'apple' => s === 'google' || s === 'apple')

const PENDING = 'ag-login'
const redirectTo = () => `${location.origin}/`

let started: Promise<void> | null = null
/** Startas en gång när appen öppnas. Ett fel (t.ex. anonyma konton avstängda) stoppar aldrig spelet. */
export function initAuth(): Promise<void> {
  if (!supabase) {
    auth.ready = true
    return Promise.resolve()
  }
  return (started ??= (async () => {
    const sb = supabase!
    sb.auth.onAuthStateChange((e, s) => {
      // tillbaka från Google/Apple: inloggad (e-post räknas i verifyCode)
      const method = String(s?.user?.app_metadata?.provider ?? 'oauth')
      if (s?.user && !s.user.is_anonymous && method !== 'email') {
        if (auth.user?.is_anonymous && auth.user.id === s.user.id) track('login', { method, linked: true })
        else if (e === 'SIGNED_IN' && auth.user?.id !== s.user.id) track('login', { method })
      }
      auth.user = s?.user ?? null
      // e-posten bekräftad (t.ex. via länken) → ingen väntande kod längre
      if (s?.user && !s.user.is_anonymous && pending.value && s.user.email === pending.value.email) setPending(null)
    })
    // Kom tillbaka från Google/Apple men kontot fanns redan → logga in på det befintliga kontot
    const back = new URLSearchParams(location.hash.slice(1) + '&' + location.search.slice(1))
    if (back.get('error_code') === 'identity_already_exists') {
      const provider = localStorage.getItem(PENDING) as Provider | null
      history.replaceState(null, '', location.pathname)
      if (provider) {
        await sb.auth.signInWithOAuth({ provider, options: { redirectTo: redirectTo() } })
        return
      }
    }
    try {
      const { data } = await sb.auth.getSession()
      if (!data.session) await sb.auth.signInAnonymously()
      auth.user = (await sb.auth.getUser()).data.user
    } catch {
      /* utan konto fungerar spelet ändå */
    }
    auth.ready = true
  })())
}

/** Token för /api-anropen (null om inget konto) */
export async function accessToken(): Promise<string | null> {
  if (!supabase) return null
  await initAuth()
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

export async function signInWith(provider: 'google' | 'apple') {
  if (!supabase) return
  track('login_start', { method: provider })
  try { localStorage.setItem(PENDING, provider) } catch { /* */ }
  const options = { redirectTo: redirectTo() }
  if (auth.user?.is_anonymous) {
    // Gäst → samma konto får Google/Apple, historiken följer med
    const { error } = await supabase.auth.linkIdentity({ provider, options })
    if (!error) return
  }
  const { error } = await supabase.auth.signInWithOAuth({ provider, options })
  if (error) throw error
}

// ---------- E-post med engångskod ----------
// Mejlet innehåller en kod som skrivs in i appen. (En länk öppnas i Safari på iPhone, och Safari delar
// inte inloggning med appen på hemskärmen – därför kod.) Länken i mejlet fungerar också i webbläsaren.
type OtpType = 'email' | 'email_change'
const PENDING_EMAIL = 'ag-pending-email'
function readPending(): { email: string; type: OtpType } | null {
  try { return JSON.parse(localStorage.getItem(PENDING_EMAIL) ?? 'null') } catch { return null }
}
/** E-post som väntar på koden (överlever att appen stängs) */
export const pending = reactive({ value: readPending() })
function setPending(v: { email: string; type: OtpType } | null) {
  pending.value = v
  try { v ? localStorage.setItem(PENDING_EMAIL, JSON.stringify(v)) : localStorage.removeItem(PENDING_EMAIL) } catch { /* */ }
}

/** Skickar ett mejl med en kod. Gäst → e-posten läggs till på samma konto (historiken följer med). */
export async function signInWithEmail(email: string) {
  if (!supabase) return
  const emailRedirectTo = redirectTo()
  if (auth.user?.is_anonymous) {
    // språket följer med så att mejlet skrivs på rätt språk (mallen läser .Data.lang)
    const { error } = await supabase.auth.updateUser({ email, data: { lang: locale.value } }, { emailRedirectTo })
    if (!error) {
      track('otp_sent', { type: 'new_email' })
      return setPending({ email, type: 'email_change' })
    }
    if (!/already|exists|registered/i.test(error.message)) throw error
  }
  // Har redan ett konto med den e-posten → vanlig inloggning med kod
  const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo, data: { lang: locale.value } } })
  if (error) {
    track('otp_failed', { step: 'send', error: error.message })
    throw error
  }
  track('otp_sent', { type: 'existing_email' })
  setPending({ email, type: 'email' })
}

/** Koden från mejlet → inloggad */
export async function verifyCode(code: string) {
  if (!supabase || !pending.value) throw new Error('no_pending')
  const { email, type } = pending.value
  const { data, error } = await supabase.auth.verifyOtp({ email, token: code.replace(/\D/g, ''), type })
  if (error) {
    track('otp_failed', { step: 'verify', error: error.message })
    throw error
  }
  track('login', { method: 'email', linked: type === 'email_change' })
  setPending(null)
  if (data.user) auth.user = data.user
}
export const cancelPending = () => setPending(null)

export async function signOut() {
  if (!supabase) return
  track('logout')
  await supabase.auth.signOut()
  auth.user = null
  try {
    await supabase.auth.signInAnonymously() // fortsätt som gäst
    auth.user = (await supabase.auth.getUser()).data.user
  } catch { /* */ }
}
