<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRegisterSW } from 'virtual:pwa-register/vue'
import { detectLocale, locale, t } from './i18n'
import { setWho, track, trackOpen } from './lib/analytics'
import { refreshPush } from './lib/push'
import Home from './views/Home.vue'
import LocalGame from './views/LocalGame.vue'
import OnlineGame from './views/OnlineGame.vue'
import Profile from './views/Profile.vue'
import DailyGame from './views/DailyGame.vue'
import { auth, initAuth } from './lib/auth'
import { loadAvatar } from './lib/avatar'
import type { Session } from './lib/session'
import { takeLinkParams } from './lib/share'

type View = 'home' | 'local' | 'host' | 'join' | 'profile' | 'daily'

// Inbjudningslänk (?join=1234) eller länk från ett resultatkort (?ref=card)
const link = takeLinkParams()
/** rumskod från inbjudningslänken – appen öppnar "Gå med" direkt */
const invite = ref<string | null>(link.join)
// Språk utifrån landet besökaren är i (om spelaren inte själv valt språk)
detectLocale().finally(() => trackOpen(locale.value, link.ref))
// Konto i bakgrunden: gäster får tyst ett anonymt konto (historiken sparas), inloggade loggas in igen
initAuth()
refreshPush()
const view = ref<View>(invite.value ? 'join' : link.open === 'daily' ? 'daily' : 'home')
// Tryck på en notis medan appen redan är öppen: service workern säger vart (bara från startsidan – aldrig mitt i ett spel)
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type !== 'open') return
  const l = takeLinkParams(String(e.data.url), false)
  if (l.ref) track('push_open', { ref: l.ref })
  if (l.open === 'daily' && view.value === 'home') go('daily')
})
/** pågående spel att gå tillbaka till (från kortet på startsidan) */
const resume = ref<Session | null>(null)
/**
 * Kubvändning mellan startsidan och rummen: Skapa rum är kubens vänstra sida, Gå med den högra.
 * cube-l = kuben vrids så att vänstra sidan kommer fram, cube-r = högra.
 */
const cube = ref('none')
const reduceMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
function cubeFor(from: View, to: View): string {
  if (reduceMotion) return 'none'
  if (from === 'home' && to === 'host') return 'cube-l'
  if (from === 'home' && to === 'join') return 'cube-r'
  if (from === 'host' && to === 'home') return 'cube-r'
  if (from === 'join' && to === 'home') return 'cube-l'
  return 'none'
}
function go(v: View, s: Session | null = null) {
  cube.value = cubeFor(view.value, v)
  resume.value = s
  invite.value = null
  view.value = v
}

// ---------- Adminpanelen: vem är online och var i appen ----------
let savedName: string | undefined
try { savedName = localStorage.getItem('ag-name') || undefined } catch { /* */ }
setWho({ name: savedName, avatar: loadAvatar() })
watch(view, (v, old) => {
  setWho({ view: v, ...(v === 'home' || v === 'profile' || v === 'daily' ? { room: null } : {}) })
  if (old) track('view', { view: v, from: old })
}, { immediate: true })
watch(
  () => auth.user,
  (u) => setWho({ uid: u?.id, registered: !!u && !u.is_anonymous }),
  { immediate: true },
)

// ---------- Nya versioner ----------
// Appen sparas i webbläsaren (PWA). Leta efter en ny version när appen öppnas,
// när man kommer tillbaka till den och en gång i timmen.
const { needRefresh, updateServiceWorker } = useRegisterSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return
    const check = () => reg.update().catch(() => {})
    setInterval(check, 60 * 60 * 1000)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check()
    })
  },
})
// På startsidan byts versionen direkt – under ett spel väntar vi (notisen nedan)
watch(
  [needRefresh, view],
  ([ready, v]) => {
    if (ready && v === 'home') updateServiceWorker(true)
  },
  { immediate: true },
)
</script>

<template>
  <Transition :name="cube">
    <div :key="view" class="face">
      <Home v-if="view === 'home'" @go="go($event)" @resume="go($event.host ? 'host' : 'join', $event)" />
      <LocalGame v-else-if="view === 'local'" @exit="go('home')" />
      <Profile v-else-if="view === 'profile'" @exit="go('home')" />
      <DailyGame v-else-if="view === 'daily'" @exit="go('home')" />
      <OnlineGame v-else :key="view" :mode="view" :resume="resume" :invite="invite" @exit="go('home')" @profile="go('profile')" />
    </div>
  </Transition>

  <div v-if="needRefresh && view !== 'home'" class="update" role="status">
    <span>{{ t('update.available') }}</span>
    <button class="update-btn" @click="updateServiceWorker(true)">{{ t('update.button') }}</button>
  </div>
</template>

<style scoped>
/* Omslaget runt varje sida: samma luft mellan delarna som #app ger (rubrik, kort, knappar) */
.face { flex: 1; display: flex; flex-direction: column; gap: 18px; }
/* ---------- Kubvändningen ----------
   Under vändningen ligger båda sidorna fast över hela skärmen (samma mått och marginaler som #app),
   och varje sida vrids runt sin kant så att de ser ut som två sidor av samma kub. */
.cube-l-enter-active, .cube-l-leave-active, .cube-r-enter-active, .cube-r-leave-active {
  position: fixed; top: 0; bottom: 0; left: 0; right: 0; max-width: 520px; margin: 0 auto; overflow: hidden;
  padding: max(16px, env(safe-area-inset-top)) 18px max(20px, env(safe-area-inset-bottom));
  background: radial-gradient(120% 70% at 50% 0%, #2a2253 0%, var(--bg) 60%), var(--bg); backface-visibility: hidden;
  transition: transform .6s cubic-bezier(.65, 0, .35, 1), filter .6s cubic-bezier(.65, 0, .35, 1);
}
/* vänstra sidan kommer fram: den gamla sidan vrids bort åt höger */
.cube-l-leave-to { transform-origin: 0 50%; transform: perspective(1400px) translateX(100%) rotateY(90deg); filter: brightness(.45); }
.cube-l-enter-from { transform-origin: 100% 50%; transform: perspective(1400px) translateX(-100%) rotateY(-90deg); filter: brightness(.45); }
.cube-l-enter-active { transform-origin: 100% 50%; }
.cube-l-leave-active { transform-origin: 0 50%; }
/* högra sidan kommer fram: den gamla sidan vrids bort åt vänster */
.cube-r-leave-to { transform-origin: 100% 50%; transform: perspective(1400px) translateX(-100%) rotateY(-90deg); filter: brightness(.45); }
.cube-r-enter-from { transform-origin: 0 50%; transform: perspective(1400px) translateX(100%) rotateY(90deg); filter: brightness(.45); }
.cube-r-enter-active { transform-origin: 0 50%; }
.cube-r-leave-active { transform-origin: 100% 50%; }
.update {
  position: fixed; left: 50%; top: calc(10px + env(safe-area-inset-top)); transform: translateX(-50%);
  z-index: 20; display: flex; align-items: center; gap: 12px; max-width: calc(100% - 32px);
  padding: 8px 8px 8px 16px; border-radius: 999px; white-space: nowrap;
  background: rgba(21, 17, 43, .94); color: var(--ink); font-size: 14px; box-shadow: 0 6px 20px rgba(0,0,0,.4);
}
.update-btn {
  border: 0; border-radius: 999px; padding: 6px 12px; cursor: pointer;
  background: var(--gold); color: #15112b; font: 800 13px Inter, sans-serif;
}
</style>
