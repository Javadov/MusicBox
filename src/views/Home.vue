<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import PanoramaTimeline from '../components/PanoramaTimeline.vue'
import Logo from '../components/Logo.vue'
import SignPost from '../components/SignPost.vue'
import LangSelect from '../components/LangSelect.vue'
import InstallPrompt from '../components/InstallPrompt.vue'
import { supabase } from '../lib/room'
import { unlockAudio } from '../lib/audio'
import { clearSession, loadSession, type Session } from '../lib/session'
import { t } from '../i18n'
import { isGuest } from '../lib/auth'
import { loadAvatar } from '../lib/avatar'
import { track } from '../lib/analytics'
import { disablePush, enablePush, push, pushNeedsInstall, pushSupported, type PushResult } from '../lib/push'
import { DAILY_SONGS, dayNumber, gridOf, isDone, loadState, msToNext, scoreOf, streak } from '../lib/daily'
import { motionSupported, requestMotion, saveTilt, tiltSaved } from '../lib/motion'
const emit = defineEmits<{ go: [view: 'local' | 'host' | 'join' | 'profile' | 'daily']; resume: [session: Session] }>()
const online = !!supabase
/** året i tidspanoramat på startsidan */
const year = ref(1989)
const avatar = loadAvatar()

// ---------- Tipset "dra åt sidan" visas bara tills man har dragit en gång ----------
const DRAGGED = 'ag-dragged'
const showHint = ref(!(() => { try { return localStorage.getItem(DRAGGED) } catch { return null } })())
function dragged() {
  track('timeline_drag')
  showHint.value = false
  try { localStorage.setItem(DRAGGED, '1') } catch { /* */ }
}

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
/** en ruta per låt: kod (0–4, x) för spelade, tom för ospelade */
const cells = Array.from({ length: DAILY_SONGS }, (_, i) => gridOf(daily)[i] ?? '')
const countdown = ref('')
function tick() {
  const ms = msToNext()
  const h = Math.floor(ms / 36e5)
  const m = Math.floor((ms % 36e5) / 6e4)
  countdown.value = h ? `${h} h ${m} min` : `${m} min`
}
tick()
const timer = setInterval(tick, 30_000)
onBeforeUnmount(() => clearInterval(timer))
const dailySub = () =>
  dailyDone
    ? `${scoreOf(daily)} ${t('common.pointsShort')} · ${t('daily.next', { time: countdown.value })}`
    : daily.guesses.length
      ? t('daily.continue')
      : dailyStreak > 1 ? t('daily.keepStreak', { n: dailyStreak }) : t('daily.sub')
function openDaily() {
  unlockAudio() // i samma tryck, annars tillåter iOS inte ljud
  emit('go', 'daily')
}

// ---------- Inställningar (språk, notiser, luta) ----------
const sheet = ref(false)
const showBell = pushSupported || pushNeedsInstall
const note = ref('')
const PUSH_TEXT: Record<PushResult, 'push.on' | 'push.denied' | 'push.install' | 'push.error'> = {
  on: 'push.on', denied: 'push.denied', install: 'push.install', unsupported: 'push.install', error: 'push.error',
}
async function toggleBell() {
  if (push.on) {
    await disablePush()
    note.value = t('push.off')
    return
  }
  note.value = t(PUSH_TEXT[await enablePush('home')])
}
function openSheet() {
  note.value = ''
  sheet.value = true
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
      <div class="middle-in">
        <PanoramaTimeline v-model="year" intro :tilt="tilt" @pointerdown.once="dragged" />
        <p class="hint" :class="{ gone: !showHint }">{{ t('home.intro1') }}</p>
      </div>
    </div>

    <div class="stack actions">
      <button id="btn-daily" class="daily" :class="{ done: dailyDone }" @click="openDaily">
        <span class="cells" aria-hidden="true">
          <i v-for="(c, i) in cells" :key="i" :class="c ? `c${c}` : ''" />
        </span>
        <span class="d-text">
          <strong>{{ t('daily.title') }} <span class="d-num">#{{ today }}</span></strong>
          <span class="d-sub">{{ dailySub() }}</span>
        </span>
        <svg class="d-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
      </button>
      <!-- "Spela på en mobil" är gömd tills vidare (fokus på multiplayer). Visas bara om online saknas. -->
      <button v-if="SHOW_LOCAL || !online" id="btn-local" class="btn" @click="$emit('go', 'local')">{{ t('home.local') }}</button>
      <!-- Vägskylten: vänster = Skapa rum, höger = Gå med. Profil och inställningar i de tomma hörnen. -->
      <SignPost :disabled="!online" @pick="(w) => $emit('go', w)">
        <button v-if="online" id="btn-profile" class="round foot-l" :class="{ in: !isGuest }" :aria-label="t('account.profile')" @click="$emit('go', 'profile')">
          <span v-if="avatar" class="me" aria-hidden="true">{{ avatar }}</span>
          <svg v-else viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>
        </button>
        <button id="btn-settings" class="round foot-r" :aria-label="t('home.settings')" @click="openSheet">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
        </button>
      </SignPost>
      <p v-if="!online" class="muted small center">{{ t('home.noOnline') }}</p>
    </div>

    <!-- Inställningar: ett ark nerifrån -->
    <Transition name="sheet">
      <div v-if="sheet" class="backdrop" @click.self="sheet = false">
        <section class="sheet" role="dialog" aria-modal="true" :aria-label="t('home.settings')">
          <div class="grip" aria-hidden="true" />
          <h2>{{ t('home.settings') }}</h2>
          <div class="row">
            <span>{{ t('home.language') }}</span>
            <LangSelect />
          </div>
          <button v-if="showBell" id="btn-bell" class="row switch-row" :aria-pressed="push.on" @click="toggleBell">
            <span>{{ t('push.bell') }}</span>
            <span class="switch" :class="{ on: push.on }" aria-hidden="true" />
          </button>
          <button v-if="motionSupported" id="btn-tilt" class="row switch-row" :aria-pressed="tilt" @click="toggleTilt">
            <span>{{ t('home.tiltShort') }}</span>
            <span class="switch" :class="{ on: tilt }" aria-hidden="true" />
          </button>
          <p v-if="note" class="note" role="status">{{ note }}</p>
          <button class="btn ghost" @click="sheet = false">{{ t('common.done') }}</button>
        </section>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.home {
  position: fixed; top: 0; left: 0; right: 0; z-index: 1;
  height: 100vh; height: 100lvh; /* hela skärmen direkt vid start */
  display: flex; flex-direction: column; gap: 12px;
  width: 100%; max-width: 520px; margin: 0 auto;
  padding: calc(env(safe-area-inset-top) + 28px) 18px calc(env(safe-area-inset-bottom) + 18px);
  overflow: hidden; overscroll-behavior: none;
}

.hero { display: flex; justify-content: center; }
.brand { display: flex; justify-content: center; margin: 0; }
.brand :deep(.word) { font-size: clamp(30px, 9.5vw, 40px); }
/* Profil och inställningar vid stolpens fot */
.round {
  position: absolute; bottom: 0; width: 48px; height: 48px; border: 0; padding: 0; border-radius: 50%; cursor: pointer; display: grid; place-items: center;
  background: rgba(255, 255, 255, .05); color: var(--muted); box-shadow: inset 0 0 0 2px var(--line);
}
.foot-l { left: 6px; bottom: 6px; }
/* inställningar i den tomma hörnan uppe till höger, profilen nere till vänster – skylten i mitten */
.foot-r { right: 6px; top: 34px; bottom: auto; }
/* Kortare skärmar: tidslinjen krymper lite så att allt får plats */
/* Tidslinjen krymper efter hur mycket plats mitten får (små telefoner, installationsrutan) */
.middle { container-type: size; }
@container (max-height: 340px) { .middle-in { zoom: .85; } }
@container (max-height: 290px) { .middle-in { zoom: .72; } }
@container (max-height: 245px) { .middle-in { zoom: .58; } }
@container (max-height: 195px) { .middle-in { zoom: .45; } }
.round svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
.round.in { box-shadow: inset 0 0 0 2px var(--gold); color: var(--gold); }
.me { font-size: 24px; line-height: 1; }

.middle { flex: 1; display: flex; flex-direction: column; justify-content: center; min-height: 0; }
.hint { margin: 12px 0 0; text-align: center; font-size: 14px; color: var(--muted); opacity: .8; transition: opacity .6s; }
.hint.gone { opacity: 0; }

.actions { gap: 10px; }

/* Dagens 5 låtar: en lugn rad – fem rutor visar hur det gick */
.daily {
  display: flex; align-items: center; gap: 14px; width: 100%; min-height: 64px; padding: 12px 14px 12px 16px; text-align: left;
  border: 0; border-radius: 18px; cursor: pointer; color: var(--ink);
  background: rgba(255, 255, 255, .05); box-shadow: inset 0 0 0 1px var(--line);
}
.daily:not(.done) { box-shadow: inset 0 0 0 1px rgba(255, 181, 71, .45); }
.cells { display: grid; grid-template-columns: repeat(5, 8px); gap: 3px; flex: none; }
.cells i { width: 8px; height: 22px; border-radius: 3px; background: rgba(255, 255, 255, .1); }
/* en färg (guld) – starkare ju närmare året */
.cells .c0 { background: var(--gold); }
.cells .c1 { background: rgba(255, 181, 71, .72); }
.cells .c2 { background: rgba(255, 181, 71, .45); }
.cells .c3 { background: rgba(255, 181, 71, .25); }
.cells .c4 { background: rgba(255, 255, 255, .16); }
.cells .cx { background: transparent; box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, .2); }
.d-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.d-text strong { font: 700 16px Inter, sans-serif; }
.d-num { color: var(--muted); font-weight: 600; }
.d-sub { font-size: 13px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.d-arrow { width: 18px; height: 18px; flex: none; fill: none; stroke: var(--muted); stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }

.resume { border: 2px solid var(--gold); gap: 12px; }
/* Två knappar sida vid sida: "Gå tillbaka" lite bredare, texten bryts aldrig */
.resume-actions { display: grid; grid-template-columns: 3fr 2fr; gap: 10px; }
.resume .btn { min-height: 48px; padding: 0 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 16px; }

/* Inställningsarket */
.backdrop { position: fixed; inset: 0; z-index: 10; background: rgba(8, 6, 20, .6); display: flex; align-items: flex-end; justify-content: center; }
.sheet {
  width: 100%; max-width: 520px; display: flex; flex-direction: column; gap: 4px;
  padding: 10px 18px calc(env(safe-area-inset-bottom) + 18px); border-radius: 24px 24px 0 0;
  background: var(--bg2, #1d1840); box-shadow: 0 -10px 40px rgba(0, 0, 0, .4);
}
.grip { width: 40px; height: 5px; border-radius: 3px; background: var(--line); margin: 0 auto 10px; }
.sheet h2 { margin: 0 0 8px; font: 700 18px Inter, sans-serif; }
.row {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 56px;
  font: 600 16px Inter, sans-serif; color: var(--ink); border-bottom: 1px solid var(--line);
}
.switch-row { width: 100%; padding: 0; border: 0; border-bottom: 1px solid var(--line); background: none; cursor: pointer; text-align: left; }
.switch { position: relative; width: 50px; height: 30px; border-radius: 15px; background: rgba(255, 255, 255, .14); transition: background .2s; flex: none; }
.switch::after { content: ''; position: absolute; top: 3px; left: 3px; width: 24px; height: 24px; border-radius: 50%; background: #fff; transition: transform .2s; }
.switch.on { background: var(--gold); }
.switch.on::after { transform: translateX(20px); }
.note { margin: 10px 0 0; font-size: 14px; color: var(--muted); }
.sheet .btn { margin-top: 14px; }
.sheet-enter-active, .sheet-leave-active { transition: opacity .25s; }
.sheet-enter-active .sheet, .sheet-leave-active .sheet { transition: transform .3s cubic-bezier(.2, .8, .2, 1); }
.sheet-enter-from, .sheet-leave-to { opacity: 0; }
.sheet-enter-from .sheet, .sheet-leave-to .sheet { transform: translateY(100%); }
</style>
