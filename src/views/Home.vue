<script setup lang="ts">
import { ref } from 'vue'
import PanoramaTimeline from '../components/PanoramaTimeline.vue'
import Logo from '../components/Logo.vue'
import LangSelect from '../components/LangSelect.vue'
import InstallPrompt from '../components/InstallPrompt.vue'
import { supabase } from '../lib/room'
import { unlockAudio } from '../lib/audio'
import { clearSession, loadSession, type Session } from '../lib/session'
import { t } from '../i18n'
import { isGuest } from '../lib/auth'
import { track } from '../lib/analytics'
import { disablePush, enablePush, push, pushNeedsInstall, pushSupported, type PushResult } from '../lib/push'
import { dayNumber, gridEmoji, gridOf, isDone, loadState, scoreOf, streak } from '../lib/daily'
import { motionSupported, requestMotion, saveTilt, tiltSaved } from '../lib/motion'
const emit = defineEmits<{ go: [view: 'local' | 'host' | 'join' | 'profile' | 'daily']; resume: [session: Session] }>()
const online = !!supabase
/** året i tidspanoramat på startsidan */
const year = ref(1989)

// ---------- Luta telefonen (rörelsesensorer) ----------
const tilt = ref(false)
async function toggleTilt() {
  if (tilt.value) {
    tilt.value = false
    saveTilt(false)
    return
  }
  tilt.value = await requestMotion() // iPhone frågar om tillåtelse (måste ske i trycket)
  saveTilt(tilt.value)
  track('tilt', { on: tilt.value })
}
// Var lutningen påslagen förra gången? iPhone vill ha ett tryck innan sensorerna får användas igen.
const resumeTilt = motionSupported && tiltSaved()
async function firstTouch() {
  if (!resumeTilt || tilt.value) return
  tilt.value = await requestMotion()
}
// ---------- Dagens 5 låtar ----------
const today = dayNumber()
const daily = loadState(today)
const dailyDone = isDone(daily)
const dailyStreak = streak()
const dailySub = dailyDone
  ? `${t('daily.doneShort', { n: scoreOf(daily) })} · ${gridEmoji(gridOf(daily))}`
  : daily.guesses.length
    ? t('daily.continue')
    : dailyStreak > 1 ? t('daily.keepStreak', { n: dailyStreak }) : t('daily.sub')
function openDaily() {
  unlockAudio() // i samma tryck, annars tillåter iOS inte ljud
  emit('go', 'daily')
}

// ---------- Notiser ----------
const showBell = pushSupported || pushNeedsInstall
const note = ref('')
let noteTimer: ReturnType<typeof setTimeout> | undefined
function toast(text: string) {
  note.value = text
  clearTimeout(noteTimer)
  noteTimer = setTimeout(() => (note.value = ''), 3200)
}
const PUSH_TEXT: Record<PushResult, 'push.on' | 'push.denied' | 'push.install' | 'push.error'> = {
  on: 'push.on', denied: 'push.denied', install: 'push.install', unsupported: 'push.install', error: 'push.error',
}
async function toggleBell() {
  if (push.on) {
    await disablePush()
    return toast(t('push.off'))
  }
  toast(t(PUSH_TEXT[await enablePush('home')]))
}

/** Lokalt läge (en mobil) – koden finns kvar, slå på igen här när det ska visas */
const SHOW_LOCAL = false

/** Ett onlinespel som inte avslutades (appen kraschade eller stängdes) */
const active = ref(online ? loadSession() : null)

function rejoin() {
  if (!active.value) return
  unlockAudio() // i samma tryck, annars tillåter iOS inte ljud
  emit('resume', active.value)
}
function forget() {
  clearSession()
  active.value = null
}
</script>

<template>
  <!-- Fast helskärm (som en app): inget att skrolla eller studsa, panoramat i mitten -->
  <div class="home" @pointerdown.once="firstTouch">
    <header class="hero">
      <h1 class="brand"><Logo :size="46" /></h1>
    </header>

    <section v-if="active" id="active-game" class="card stack resume">
      <div>
        <strong>{{ t('home.activeGame') }}</strong>
        <p class="muted small">
          {{ t('online.room', { code: active.code }) }} · {{ active.name }}<template v-if="active.host"> · {{ t('online.host') }}</template>
        </p>
      </div>
      <div class="resume-actions">
        <button id="rejoin" class="btn" @click="rejoin">{{ t('home.rejoin') }}</button>
        <button id="forget" class="btn ghost" @click="forget">{{ t('home.leaveGame') }}</button>
      </div>
    </section>
    <InstallPrompt v-else />

    <div class="middle">
      <PanoramaTimeline v-model="year" intro :tilt="tilt" @pointerdown.once="track('timeline_drag')" />
      <p class="muted center hint">{{ t('home.intro1') }}</p>
    </div>

    <div class="stack">
      <button id="btn-daily" class="daily" :class="{ done: dailyDone }" @click="openDaily">
        <span class="d-icon" aria-hidden="true">{{ dailyDone ? '✅' : '🎵' }}</span>
        <span class="d-text">
          <strong>{{ t('daily.title') }} <span class="d-num">#{{ today }}</span></strong>
          <span class="d-sub">{{ dailySub }}</span>
        </span>
        <svg class="d-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
      </button>
      <!-- "Spela på en mobil" är gömd tills vidare (fokus på multiplayer). Visas bara om online saknas. -->
      <button v-if="SHOW_LOCAL || !online" id="btn-local" class="btn" @click="$emit('go', 'local')">{{ t('home.local') }}</button>
      <button id="btn-host" class="btn" :class="{ pink: SHOW_LOCAL }" :disabled="!online" @click="unlockAudio(); $emit('go', 'host')">{{ t('home.host') }}</button>
      <button id="btn-join" class="btn ghost" :disabled="!online" @click="$emit('go', 'join')">{{ t('home.join') }}</button>
      <p v-if="!online" class="muted small center">{{ t('home.noOnline') }}</p>
    </div>
    <nav class="foot">
      <button v-if="online" id="btn-profile" class="icon-btn" :class="{ in: !isGuest }" :aria-label="t('account.profile')" @click="$emit('go', 'profile')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>
      </button>
      <button v-if="motionSupported" id="btn-tilt" class="icon-btn" :class="{ in: tilt }" :aria-pressed="tilt" :aria-label="t('home.tilt')" @click="toggleTilt">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="3" width="8" height="18" rx="2" transform="rotate(-18 12 12)" /><path d="M3.5 9.5a9 9 0 0 0 0 5 M20.5 9.5a9 9 0 0 1 0 5" /></svg>
      </button>
      <button v-if="showBell" id="btn-bell" class="icon-btn" :class="{ in: push.on }" :aria-pressed="push.on" :aria-label="t('push.bell')" @click="toggleBell">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z M10 20.5a2.2 2.2 0 0 0 4 0" /><path v-if="!push.on" d="M4 4l16 16" /></svg>
      </button>
      <LangSelect compact />
    </nav>
    <Transition name="fade"><p v-if="note" class="toast" role="status">{{ note }}</p></Transition>
  </div>
</template>

<style scoped>
.home {
  position: fixed; top: 0; left: 0; right: 0; z-index: 1;
  height: 100vh; height: 100lvh; /* hela skärmen direkt vid start */
  display: flex; flex-direction: column; gap: 14px;
  width: 100%; max-width: 520px; margin: 0 auto;
  padding: calc(env(safe-area-inset-top) + 28px) 18px calc(env(safe-area-inset-bottom) + 10px);
  overflow: hidden; overscroll-behavior: none;
}
.middle { flex: 1; display: flex; flex-direction: column; justify-content: center; min-height: 0; }
.hint { margin-top: 12px; font-size: 15px; }
.foot { display: flex; justify-content: center; align-items: center; gap: 22px; }
/* samma storlek som flaggan, ingen ram – lyser gult när man är inloggad */
.icon-btn {
  width: 44px; height: 44px; border: 0; background: transparent; padding: 0;
  display: grid; place-items: center; cursor: pointer; color: var(--muted);
}
.icon-btn svg { width: 26px; height: 26px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
.icon-btn.in { color: var(--gold); }
.hero { display: flex; justify-content: center; }
.toast {
  position: fixed; left: 50%; bottom: calc(env(safe-area-inset-bottom) + 72px); transform: translateX(-50%); z-index: 5;
  width: max-content; max-width: calc(100% - 40px); margin: 0; padding: 10px 16px; border-radius: 14px; text-align: center;
  background: rgba(21, 17, 43, .96); box-shadow: 0 6px 24px rgba(0, 0, 0, .45), inset 0 0 0 1px var(--line); font-size: 14px; font-weight: 600;
}
.fade-enter-active, .fade-leave-active { transition: opacity .25s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
/* Dagens 5 låtar: ett kort-likt val ovanför rumsknapparna */
.daily {
  display: flex; align-items: center; gap: 12px; width: 100%; min-height: 64px; padding: 10px 14px; text-align: left;
  border: 0; border-radius: 18px; cursor: pointer; color: var(--ink);
  background: linear-gradient(120deg, rgba(255, 92, 138, .22), rgba(255, 181, 71, .16)); box-shadow: inset 0 0 0 2px rgba(255, 92, 138, .45);
}
.daily.done { background: var(--card); box-shadow: inset 0 0 0 2px var(--line); }
.d-icon { font-size: 28px; line-height: 1; }
.d-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.d-text strong { font: 800 16px Inter, sans-serif; }
.d-num { color: var(--muted); font-weight: 700; }
.d-sub { font-size: 13px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.d-arrow { width: 20px; height: 20px; flex: none; fill: none; stroke: var(--muted); stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
.brand { display: flex; justify-content: center; }
.brand :deep(.word) { font-size: clamp(30px, 9.5vw, 40px); }
.resume { border: 2px solid var(--gold); gap: 12px; }
/* Två knappar sida vid sida: "Gå tillbaka" lite bredare, texten bryts aldrig */
.resume-actions { display: grid; grid-template-columns: 3fr 2fr; gap: 10px; }
.resume .btn { min-height: 48px; padding: 0 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 16px; }
</style>
