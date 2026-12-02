<script setup lang="ts">
// Dagens 5 låtar: samma låtar för alla i dag, ett försök per låt. Man får gissa medan låten spelas.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Vinyl from '../components/Vinyl.vue'
import YearSlider from '../components/YearSlider.vue'
import Loader from '../components/Loader.vue'
import Avatar from '../components/Avatar.vue'
import { playClip, stopClip, unlockAudio, playFanfare } from '../lib/audio'
import { points, verdict, yearDiff, songKey } from '../lib/game'
import { findClip, type Clip } from '../lib/itunes'
import { t } from '../i18n'
import type { Song } from '../lib/songs'
import { useNow } from '../lib/useNow'
import { track } from '../lib/analytics'
import { accountsOn } from '../lib/auth'
import { loadAvatar } from '../lib/avatar'
import { shareLink } from '../lib/share'
import { enablePush, push, pushNeedsInstall, pushSupported } from '../lib/push'
import {
  DAILY_CLIP_SECONDS, DAILY_MAX, DAILY_SONGS, dailySongs, dayNumber, getDailyBoard, gridCode, gridEmoji, gridOf,
  isDone, loadLog, loadState, logResult, msToNext, saveState, scoreOf, shareText, streak, submitDaily,
  type DailyBoard,
} from '../lib/daily'

const emit = defineEmits<{ exit: [] }>()
type Phase = 'intro' | 'loading' | 'play' | 'reveal' | 'result' | 'error'
const MID = 1992

const day = dayNumber()
const state = ref(loadState(day))
const phase = ref<Phase>(isDone(state.value) ? 'result' : 'intro')
const now = useNow()

let songs: Song[] = []
let songIdx = 0
const current = ref<(Song & Clip) | null>(null)
const year = ref(MID)
const touched = ref(false)
const blocked = ref(false)
const startAt = ref(0)
const lastGuess = ref<number | null>(null)

const index = computed(() => state.value.guesses.length) // nästa låt (0-baserat)
const progress = computed(() =>
  phase.value === 'play' && startAt.value ? Math.min(1, (now.value - startAt.value) / (DAILY_CLIP_SECONDS * 1000)) : 0,
)
const clipPlaying = computed(() => phase.value === 'play' && progress.value > 0 && progress.value < 1 && !blocked.value)
const score = computed(() => scoreOf(state.value))
const grid = computed(() => gridOf(state.value))
/** De fem rutorna överst: spelade låtar som emoji, resten tomma */
const slots = computed(() => Array.from({ length: DAILY_SONGS }, (_, i) => (i < grid.value.length ? gridEmoji(grid.value[i]) : '')))
const days = ref(streak())

async function begin() {
  await unlockAudio() // i trycket, annars tillåter iPhone inte ljud
  if (!state.value.guesses.length) track('daily_started', { day })
  phase.value = 'loading'
  try {
    songs = await dailySongs(day)
  } catch {
    phase.value = 'error'
    return
  }
  // hoppa förbi låtar som redan spelats i dag (fortsätter där man slutade)
  const played = new Set(state.value.keys)
  songIdx = 0
  while (songIdx < songs.length && played.has(songKey(songs[songIdx]))) songIdx++
  next()
}

async function next() {
  if (isDone(state.value)) return finish()
  phase.value = 'loading'
  let clip: Clip | null = null
  let song: Song | undefined
  while (!clip && songIdx < songs.length) {
    song = songs[songIdx++]
    clip = await findClip(song)
  }
  if (!clip || !song) {
    phase.value = 'error'
    return
  }
  current.value = { ...song, ...clip, y: song.y }
  year.value = MID
  touched.value = false
  phase.value = 'play'
  play()
}

async function play() {
  if (!current.value) return
  blocked.value = false
  startAt.value = Date.now() + 300
  const ok = await playClip(current.value.previewUrl, startAt.value, undefined, DAILY_CLIP_SECONDS)
  if (!ok && Date.now() - startAt.value < 1000) blocked.value = true
}

/** Låser gissningen – sparas direkt, så att samma låt inte kan spelas om */
function lock() {
  const c = current.value
  if (!c || !touched.value) return
  stopClip()
  lastGuess.value = year.value
  const s = state.value
  state.value = { ...s, guesses: [...s.guesses, year.value], years: [...s.years, c.y], keys: [...s.keys, songKey(c)] }
  saveState(state.value)
  phase.value = 'reveal'
}

function finish() {
  stopClip()
  const s = state.value
  logResult(day, scoreOf(s))
  days.value = streak()
  track('daily_finished', { day, score: scoreOf(s), grid: gridOf(s), streak: days.value })
  phase.value = 'result'
  if (scoreOf(s) >= 300) playFanfare(0.4)
  if (accountsOn) {
    let name: string | undefined
    try { name = localStorage.getItem('ag-name') || undefined } catch { /* */ }
    submitDaily(s, name, loadAvatar()).finally(loadBoard)
  }
}

// ---------- Resultat ----------
const board = ref<DailyBoard | null>(null)
const boardLoading = ref(false)
async function loadBoard() {
  if (!accountsOn) return
  boardLoading.value = true
  const b = await getDailyBoard(day).catch(() => null)
  // bara ett riktigt svar räknas (annars visas "kunde inte hämtas")
  board.value = b && Array.isArray(b.top) ? { ...b, friends: Array.isArray(b.friends) ? b.friends : [], count: b.count ?? b.top.length } : null
  boardLoading.value = false
}
const shareNote = ref('')
async function share() {
  const text = shareText(day, score.value, grid.value, days.value, `${location.origin}/?ref=daily`)
  // texten innehåller redan länken – dela allt som text (behåller radbrytningarna i chattar)
  const res = await shareLink('', text).catch(() => 'cancelled' as const)
  track('daily_share', { method: res, day })
  if (res === 'copied') {
    shareNote.value = t('daily.copied')
    setTimeout(() => (shareNote.value = ''), 2500)
  }
}
const countdown = computed(() => {
  const ms = msToNext(new Date(now.value))
  const h = Math.floor(ms / 36e5)
  const m = Math.floor((ms % 36e5) / 6e4)
  const s = Math.floor((ms % 6e4) / 1000)
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':')
})
const meInTop = computed(() => !!board.value?.top.some((r) => r.me))
const playedBefore = computed(() => Object.keys(loadLog()).length)

// Påminnelse: erbjuds efter resultatet om notiser inte redan är på
const pushMsg = ref('')
const showPushCard = computed(() => (pushSupported || pushNeedsInstall) && !push.on && (typeof Notification === 'undefined' || Notification.permission !== 'denied'))
async function remindMe() {
  const r = await enablePush('daily')
  pushMsg.value = t(r === 'on' ? 'push.on' : r === 'denied' ? 'push.denied' : r === 'error' ? 'push.error' : 'push.install')
}

onMounted(() => {
  if (phase.value === 'result') loadBoard()
})
onBeforeUnmount(stopClip)
</script>

<template>
  <div class="topbar">
    <button class="back" @click="emit('exit')">{{ t('common.exit') }}</button>
    <span class="muted small">#{{ day }}</span>
  </div>

  <!-- Rutorna: hur det gått hittills -->
  <div v-if="phase !== 'intro' && phase !== 'error' && phase !== 'result'" class="slots" aria-hidden="true">
    <span v-for="(e, i) in slots" :key="i" class="slot" :class="{ now: i === index && phase !== 'reveal', filled: !!e }">{{ e }}</span>
  </div>

  <!-- START -->
  <template v-if="phase === 'intro'">
    <section class="intro center stack">
      <div class="badge">🎵</div>
      <h2>{{ t('daily.title') }}</h2>
      <p class="muted">{{ t('daily.intro') }}</p>
      <p v-if="days > 1" class="streak">{{ t('daily.streak', { n: days }) }}</p>
      <button id="daily-start" class="btn pink" @click="begin">{{ t(state.guesses.length ? 'daily.continue' : 'daily.start') }}</button>
    </section>
  </template>

  <Loader v-else-if="phase === 'loading'" inline :text="t('common.loadingNext')" />

  <section v-else-if="phase === 'error'" class="card stack center">
    <p class="error">{{ t('local.errClips') }}</p>
    <button class="btn" @click="begin">{{ t('daily.continue') }}</button>
  </section>

  <!-- LYSSNA + GISSA -->
  <template v-else-if="phase === 'play' && current">
    <Vinyl :playing="clipPlaying" :progress="progress" />
    <div class="center">
      <button v-if="blocked" class="btn pink" @click="play">{{ t('common.tapToPlay') }}</button>
      <p v-else-if="progress < 1" class="muted">{{ t('local.listening', { s: Math.max(0, Math.ceil(DAILY_CLIP_SECONDS - progress * DAILY_CLIP_SECONDS)) }) }}</p>
      <p v-else class="muted">{{ t('local.songOver') }}</p>
    </div>
    <section class="card stack">
      <YearSlider v-model="year" @interact="touched = true" />
      <button id="lock" class="btn" :disabled="!touched" @click="lock">{{ t(touched ? 'common.done' : 'common.dragToPick') }}</button>
    </section>
  </template>

  <!-- SVARET -->
  <template v-else-if="phase === 'reveal' && current">
    <Vinyl :artwork="current.artwork" />
    <div class="center stack answer">
      <div class="big-year">{{ current.y }}</div>
      <h3>{{ current.t }}</h3>
      <p class="muted">{{ current.a }}</p>
    </div>
    <div class="my-guess">
      <span class="muted">{{ t('daily.yourGuess', { y: lastGuess ?? '–' }) }}</span>
      <span class="tag" :class="{ gold: (yearDiff(lastGuess, current.y) ?? 99) <= 2 }">{{ gridEmoji(gridCode(lastGuess, current.y)) }} {{ t(verdict(yearDiff(lastGuess, current.y))) }}</span>
      <span class="pts">+{{ points(lastGuess, current.y) }}</span>
    </div>
    <button id="daily-next" class="btn" @click="isDone(state) ? finish() : next()">
      {{ t(isDone(state) ? 'daily.seeResult' : 'common.nextSong') }}
    </button>
  </template>

  <!-- RESULTAT -->
  <template v-else-if="phase === 'result'">
    <section class="result center stack">
      <h2>{{ t('daily.title') }} #{{ day }}</h2>
      <div class="score"><span class="num">{{ score }}</span><span class="muted">/ {{ DAILY_MAX }}</span></div>
      <div class="grid-big">{{ gridEmoji(grid) }}</div>
      <p v-if="days > 1" class="streak">{{ t('daily.streak', { n: days }) }}</p>
      <button id="daily-share" class="btn pink share" @click="share">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12 M7 8l5-5 5 5 M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg>
        {{ t('share.result') }}
      </button>
      <p v-if="shareNote" class="small mint-text" role="status">{{ shareNote }}</p>
      <p class="muted small">{{ t('daily.next', { time: countdown }) }}</p>
    </section>

    <section v-if="showPushCard || pushMsg" class="card stack push-card">
      <p class="push-text"><span aria-hidden="true">🔔</span> {{ pushMsg || t(pushNeedsInstall ? 'push.install' : 'push.prompt') }}</p>
      <button v-if="!pushMsg && !pushNeedsInstall" id="remind-me" class="btn small" @click="remindMe">{{ t('push.enable') }}</button>
    </section>

    <section v-if="accountsOn" class="card stack">
      <div class="board-head">
        <h3>{{ t('daily.board') }}</h3>
        <span v-if="board" class="muted small">{{ t('daily.players', { n: board.count }) }}</span>
      </div>
      <Loader v-if="boardLoading && !board" inline />
      <template v-else-if="board">
        <ol class="board">
          <li v-for="(r, i) in board.top" :key="r.user_id" :class="{ me: r.me }">
            <span class="place">{{ i + 1 }}</span>
            <Avatar :id="r.user_id" :avatar="r.avatar ?? undefined" :size="30" />
            <span class="nm">{{ r.name || t('daily.guest') }}</span>
            <span class="mini-grid">{{ gridEmoji(r.grid) }}</span>
            <span class="pts">{{ r.score }}</span>
          </li>
        </ol>
        <p v-if="board.me && !meInTop" class="small center">{{ t('daily.yourPlace', { n: board.me.place }) }}</p>
        <template v-if="board.friends.length">
          <h3>{{ t('daily.friends') }}</h3>
          <ol class="board">
            <li v-for="r in board.friends" :key="r.user_id">
              <Avatar :id="r.user_id" :avatar="r.avatar ?? undefined" :size="30" />
              <span class="nm">{{ r.name || t('daily.guest') }}</span>
              <span class="mini-grid">{{ gridEmoji(r.grid) }}</span>
              <span class="pts">{{ r.score }}</span>
            </li>
          </ol>
        </template>
      </template>
      <p v-else class="muted small">{{ t('daily.noBoard') }}</p>
    </section>
    <p v-if="playedBefore <= 1" class="muted small center">{{ t('daily.comeBack') }}</p>
    <button class="btn ghost" @click="emit('exit')">{{ t('common.toStart') }}</button>
  </template>
</template>

<style scoped>
.push-card { border: 2px solid rgba(255, 181, 71, .45); gap: 10px; }
.push-text { margin: 0; font-weight: 600; }
.push-card .btn.small { width: 100%; }
.slots { display: flex; justify-content: center; gap: 8px; }
.slot {
  width: 40px; height: 40px; border-radius: 10px; display: grid; place-items: center; font-size: 24px;
  background: rgba(255, 255, 255, .06); box-shadow: inset 0 0 0 2px var(--line);
}
.slot.filled { background: transparent; box-shadow: none; }
.slot.now { box-shadow: inset 0 0 0 2px var(--gold); }
.intro { padding-top: 6vh; gap: 14px; }
.intro h2 { margin: 0; }
.intro p { margin: 0; max-width: 34ch; margin-inline: auto; }
.badge { font-size: 64px; line-height: 1; }
.streak { color: var(--gold); font-weight: 800; margin: 0; }
.answer { gap: 6px; }
.my-guess { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; }
.pts { font-weight: 800; font-variant-numeric: tabular-nums; }
.result { gap: 10px; }
.result h2 { margin: 0; }
.score { display: flex; align-items: baseline; justify-content: center; gap: 8px; }
.score .num { font: 800 56px Unbounded, sans-serif; color: var(--gold); line-height: 1; }
.grid-big { font-size: 38px; letter-spacing: 6px; }
.share { display: flex; align-items: center; justify-content: center; gap: 10px; }
.share svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.mint-text { color: var(--mint); margin: 0; font-weight: 700; }
.board-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
.board-head h3 { margin: 0; }
.board { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.board li { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 12px; background: var(--bg2); }
.board li.me { box-shadow: inset 0 0 0 2px var(--gold); }
.place { width: 2ch; text-align: right; color: var(--muted); font-weight: 800; font-variant-numeric: tabular-nums; }
.nm { flex: 1; min-width: 0; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mini-grid { font-size: 13px; letter-spacing: 1px; flex: none; }
</style>
