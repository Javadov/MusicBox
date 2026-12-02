<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import Vinyl from '../components/Vinyl.vue'
import YearSlider from '../components/YearSlider.vue'
import Standings from '../components/Standings.vue'
import FinalResults from '../components/FinalResults.vue'
import Coin from '../components/icons/Coin.vue'
import Loader from '../components/Loader.vue'
import Avatar from '../components/Avatar.vue'
import AvatarPicker from '../components/AvatarPicker.vue'
import TeamStandings from '../components/TeamStandings.vue'
import { loadAvatar, saveAvatar, defaultAvatar } from '../lib/avatar'
import { TEAM_HEX } from '../lib/teams'
import { minPlayersFor, teamOf, type TeamMode } from '../lib/game'
import type { MessageKey } from '../i18n'
import AccountLine from '../components/AccountLine.vue'
import AuthSheet from '../components/AuthSheet.vue'
import { initAuth, isGuest, accountsOn } from '../lib/auth'
import { getMe, reportMatch, setAvatar as setAvatarApi, setName } from '../lib/account'
import { CLIP_SECONDS, playClip, stopClip, unlockAudio } from '../lib/audio'
import { verdict, yearDiff } from '../lib/game'
import { APP_VERSION, CODE_LENGTH, clipLength, guessWindow, makeCode, useRoom } from '../lib/room'
import { forceUpdate } from '../lib/install'
import { flush, setWho, track } from '../lib/analytics'
import QrCode from '../components/QrCode.vue'
import { inviteUrl, shareLink } from '../lib/share'
import { locale } from '../i18n'
import ListSelect from '../components/ListSelect.vue'
import { listName, t } from '../i18n'
import { DEFAULT_LIST, getList, type ListId } from '../lib/songs'
import { useNow } from '../lib/useNow'
import { clearSession, saveSession, touchSession, type Session } from '../lib/session'

const props = defineProps<{ mode: 'host' | 'join'; resume?: Session | null; /** rumskod från en inbjudningslänk */ invite?: string | null }>()
const emit = defineEmits<{ exit: []; profile: [] }>()
const isHost = props.mode === 'host'

let savedName = ''
try { savedName = localStorage.getItem('ag-name') ?? '' } catch { /* */ }
const name = ref(props.resume?.name ?? savedName)
const code = ref(props.resume?.code ?? props.invite ?? (isHost ? makeCode() : ''))

/** Lämnar med flit (← Lämna / Till start) – glöm spelet så det inte erbjuds igen på startsidan. */
function exitGame() {
  const st = room.value?.state.value
  // lämnade mitt i (eller i lobbyn) – för statistiken över de som slutar tidigt
  if (st && st.phase !== 'final') {
    track('left', { phase: st.phase, round: st.round, total: st.total, host: isHost }, code.value)
    flush()
  }
  clearSession()
  emit('exit')
}
const codeOk = computed(() => new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code.value.trim()))
const room = shallowRef<ReturnType<typeof useRoom> | null>(null)
const year = ref(1992)
const blocked = ref(false)
const now = useNow()

// värdens inställningar
const count = ref(10)
const audioAll = ref(true)
const guessSeconds = ref(20)
const guessDuring = ref(false)
const clipSeconds = ref(CLIP_SECONDS)
const list = ref<ListId>(DEFAULT_LIST)
const tokensOn = ref(true)
const teamMode = ref<TeamMode>('off')

// I läget "direkt" måste gissningstiden räcka hela låten – justera det andra valet automatiskt
function setClip(n: number) {
  clipSeconds.value = n
  if (guessDuring.value && guessSeconds.value < n) guessSeconds.value = n
}
function setGuess(n: number) {
  guessSeconds.value = n
  if (guessDuring.value && clipSeconds.value > n) clipSeconds.value = n
}
function setDuring(d: boolean) {
  guessDuring.value = d
  if (d && guessSeconds.value < clipSeconds.value) guessSeconds.value = clipSeconds.value
}
/** Lås-knappen är inaktiv tills spelaren själv har rört årshjulet den här omgången */
const touched = ref(false)

async function enter() {
  if (!name.value.trim() || !codeOk.value) return
  await unlockAudio()
  try { localStorage.setItem('ag-name', name.value.trim()) } catch { /* */ }
  const r = useRoom(code.value.trim(), name.value.trim(), isHost, avatar.value)
  // Värden fortsätter en sparad match: visa matchens inställningar, inte standardvärdena
  const st = r.state.value
  if (r.resumed && st) {
    count.value = st.total
    audioAll.value = st.audioAll
    guessSeconds.value = st.guessSeconds
    guessDuring.value = !!st.guessDuring
    clipSeconds.value = st.clipSeconds ?? CLIP_SECONDS
    list.value = st.list ?? DEFAULT_LIST
    tokensOn.value = st.tokensOn ?? true
    teamMode.value = st.teamMode ?? 'off'
  }
  room.value = r
  r.onState.value = onState
  saveSession({ code: code.value.trim(), name: name.value.trim(), host: isHost })
  track(props.resume ? 'resumed' : isHost ? 'room_created' : 'room_joined', { host: isHost, via: props.invite ? 'link' : 'typed' }, code.value.trim())
  setWho({ name: name.value.trim(), avatar: r.me.avatar, room: code.value.trim() })
  r.connect()
}

// Rummet finns inte längre (värden har avslutat) – erbjud det inte igen på startsidan
watch(
  () => room.value?.error.value?.key,
  (key) => key === 'err.noRoom' && clearSession(),
)

// Tillbaka till ett pågående spel från startsidan: gå in direkt
onMounted(() => {
  if (props.resume) enter()
})

let lastRound = ''
function onState() {
  const r = room.value!
  const s = r.state.value!
  touchSession()
  if (s.phase === 'listen' && s.roundId !== lastRound) {
    lastRound = s.roundId
    year.value = 1992
    touched.value = false
    if (s.audioAll || isHost) startAudio()
  }
  if (s.phase !== 'listen') stopClip()
}

async function startAudio() {
  const r = room.value!
  const s = r.state.value!
  if (!s.clipUrl) return
  blocked.value = false
  const ok = await playClip(s.clipUrl, r.startAt.value, undefined, clipLength(s))
  if (!ok && Date.now() - r.startAt.value < clipLength(s) * 1000 - 500) {
    blocked.value = true
    track('audio_blocked', { round: s.round }, code.value)
  }
}

// Skicka året på hjulet löpande, så det räknas om man glömmer trycka Klar!
watch([year, touched], ([y, t]) => {
  if (t) room.value?.draft(y)
})

const pushSettings = () =>
  room.value?.hostSettings({
    total: count.value,
    audioAll: audioAll.value,
    guessSeconds: guessSeconds.value,
    guessDuring: guessDuring.value,
    clipSeconds: clipSeconds.value,
    list: list.value,
    tokensOn: tokensOn.value,
    teamMode: teamMode.value,
  })
watch([count, audioAll, guessSeconds, guessDuring, clipSeconds, list, tokensOn, teamMode], pushSettings)
watch(
  () => room.value?.connected.value,
  (c) => c && isHost && pushSettings(),
)

const s = computed(() => room.value?.state.value ?? null)
const me = computed(() => room.value?.me)
const loginOpen = ref(false)

// ---------- Avatar ----------
const avatar = ref<string | undefined>(loadAvatar())
const pickerOpen = ref(false)
/** Avataren som visas innan rummet finns (vald eller en fast utifrån namnet) */
const shownAvatar = computed(() => avatar.value ?? defaultAvatar(name.value.trim() || 'x'))
function pickAvatar(a: string) {
  avatar.value = a
  saveAvatar(a)
  pickerOpen.value = false
  room.value?.setAvatar(a)
  setWho({ avatar: a })
  track('avatar_set', { avatar: a })
  if (!isGuest.value) setAvatarApi(a).catch(() => {})
}

// ---------- Lag ----------
const myTeam = computed(() => (me.value ? teamOf(s.value?.teams, me.value.id) : undefined))
const teamName = (id: string) => t(`team.${id}` as MessageKey)
const teamMates = computed(() =>
  (myTeam.value?.members ?? []).filter((id) => id !== me.value?.id).map((id) => s.value?.players.find((p) => p.id === id)?.name ?? '?'),
)
const tooFewForTeams = computed(() => teamMode.value !== 'off' && (room.value?.present.value.length ?? 0) < minPlayersFor(teamMode.value))
const inGame = computed(() => !!s.value?.players.some((p) => p.id === me.value?.id))
const elapsed = computed(() => (room.value ? now.value - room.value.startAt.value : 0))
const countdown = computed(() => Math.ceil(-elapsed.value / 1000))
const progress = computed(() =>
  s.value ? Math.min(1, Math.max(0, elapsed.value / (clipLength(s.value) * 1000))) : 0,
)
const win = computed(() => (s.value ? guessWindow(s.value) : { opens: 0, closes: 0 }))
const guessOpen = computed(() => elapsed.value >= win.value.opens * 1000)
const guessLeft = computed(() => Math.max(0, Math.ceil(win.value.closes - elapsed.value / 1000)))
const canLock = computed(() => touched.value && guessOpen.value && guessLeft.value > 0)
const lockLabel = computed(() =>
  !guessOpen.value
    ? t(s.value?.guessDuring ? 'online.waitSong' : 'online.guessAfterSong')
    : t(touched.value ? 'common.done' : 'common.dragToPick'),
)
/** Gästen har en annan appversion än värden (lokala testbyggen räknas inte) */
const outdated = computed(() => {
  const v = s.value?.v
  return !isHost && !!v && v !== APP_VERSION && !v.startsWith('dev') && !APP_VERSION.startsWith('dev')
})

// ---------- Tokens ----------
const tokensActive = computed(() => !!s.value?.tokensOn && inGame.value)
const myTokens = computed(() => (me.value ? (s.value?.tokens?.[me.value.id] ?? 0) : 0))
const mine = computed(() => room.value?.mine.value)
const hintNow = computed(() => (mine.value?.hint?.roundId === s.value?.roundId ? mine.value?.hint : null))
const doubleNow = computed(() => !!s.value && mine.value?.double === s.value.roundId)
const undoNow = computed(() => !!s.value && mine.value?.undo === s.value.roundId)
/** en token per låt: har jag redan använt en i den här låten? */
const usedNow = computed(() => !!hintNow.value || doubleNow.value || undoNow.value)
const canUndo = computed(() => tokensActive.value && myTokens.value > 0 && !usedNow.value && guessLeft.value > 1)
const peekedNow = computed(() => (mine.value?.peeked.roundId === s.value?.roundId ? mine.value!.peeked.index : []))

/** sekunder kvar tills slutresultatet visas automatiskt (efter sista låten) */
const finalLeft = computed(() => {
  const at = room.value?.finalAt.value ?? 0
  return at ? Math.max(0, Math.ceil((at - now.value) / 1000)) : 0
})
const locked = computed(() => room.value?.myGuess.value?.roundId === s.value?.roundId)
const hearsAudio = computed(() => !!s.value && (s.value.audioAll || isHost))
const revealRows = computed(() => {
  const st = s.value
  if (!st?.reveal) return []
  return st.players
    .map((p) => {
      const g = st.reveal!.guesses[p.id]
      return {
        ...p, g, diff: yearDiff(g, st.reveal!.y), pts: st.reveal!.pts[p.id] ?? 0,
        bonus: st.reveal!.bonus?.[p.id] ?? 0, auto: !!st.reveal!.auto?.[p.id],
      }
    })
    .sort((a, b) => b.pts - a.pts)
})

function lock() {
  if (!canLock.value) return
  room.value?.guess(year.value)
}
function copyCode() {
  navigator.clipboard?.writeText(code.value).catch(() => {})
}

// ---------- Inställningar: hjälptexter bakom (i), sällan ändrade val hopfällda ----------
const info = ref<'' | 'teams' | 'when' | 'tokens'>('')
const toggleInfo = (k: 'teams' | 'when' | 'tokens') => (info.value = info.value === k ? '' : k)
const moreOpen = ref(false)
const settingsSummary = computed(() =>
  [
    t('common.seconds', { n: clipSeconds.value }),
    t(guessDuring.value ? 'online.during' : 'online.after'),
    `🪙 ${t(tokensOn.value ? 'online.on' : 'online.off')}`,
  ].join(' · '),
)

// ---------- Bjud in: länk via delningsmenyn och QR-kod ----------
const showQr = ref(false)
const inviteNote = ref('')
async function invite() {
  const res = await shareLink(inviteUrl(code.value), t('invite.text', { code: code.value }))
  track('invite', { method: res, host: isHost }, code.value)
  if (res === 'copied') {
    inviteNote.value = t('invite.copied')
    setTimeout(() => (inviteNote.value = ''), 2500)
  }
}
function toggleQr() {
  showQr.value = !showQr.value
  if (showQr.value) track('invite', { method: 'qr', host: isHost }, code.value)
}
/** Till resultatkortet: mina siffror och matchens lista */
const shareInfo = computed(() => {
  const st = s.value
  if (!st || !me.value) return undefined
  return { stats: st.stats?.[me.value.id], songs: st.round || st.total, list: listName(getList(st.list).id) }
})

// ---------- Statistik (spelarna märker inget) ----------
watch(
  () => room.value?.error.value?.key,
  (key) => {
    if (!key) return
    const joinErr = ['err.noRoom', 'err.noContact', 'err.connect', 'err.noSupabase'].includes(key)
    track(joinErr && !room.value?.connected.value ? 'join_failed' : 'error', { key, host: isHost }, code.value)
  },
)
watch(() => room.value?.reconnecting.value, (r) => r && track('reconnect', { host: isHost }, code.value))
watch(outdated, (o) => o && track('outdated', { hostV: s.value?.v ?? '' }, code.value))
// Värden rapporterar rummet till "Live nu" i adminpanelen: var 30:e sekund och vid varje fasbyte
/** Vilka som är i rummet (namn, avatar, poäng, lag, online) – till "Spelar tillsammans" i adminpanelen */
function roster() {
  const st = s.value
  const r = room.value
  if (!st || !r) return []
  const online = new Set(r.present.value.map((p) => p.id))
  const list = st.phase === 'lobby' ? r.present.value : st.players
  return list.map((p) => ({
    id: p.id, name: p.name, avatar: p.avatar, online: online.has(p.id),
    total: st.totals?.[p.id], team: teamOf(st.teams, p.id)?.id,
  }))
}
function heartbeat() {
  const st = s.value
  const r = room.value
  if (!isHost || !st || !r) return
  track('heartbeat', {
    phase: st.phase, round: st.round, total: st.total, list: st.list ?? '', lang: locale.value,
    players: st.phase === 'lobby' ? r.present.value.length : st.players.length, online: r.present.value.length,
    teamMode: st.teamMode ?? 'off',
  }, code.value, roster())
  flush()
}
const beat = setInterval(heartbeat, 30_000)
watch(() => s.value?.phase, heartbeat)

// Matchen sparas i historiken när slutresultatet visas (gäster också – via det anonyma kontot)
watch(
  () => s.value?.phase === 'final' && s.value.matchId,
  (done) => {
    const st = s.value
    const r = room.value
    if (done && st && r) reportMatch(st, r.me, isHost, code.value)
  },
)
// Inloggad och aliaset är känt → hoppa över formuläret (värden skapar rummet direkt).
// Aliaset kan ändras i lobbyn med pennan.
const editName = ref(false)
const nameKnown = computed(() => !isGuest.value && !!name.value.trim() && !editName.value)
/** Ansluter (eller värden skapar rummet direkt) → visa laddningsvyn */
const connectingView = computed(() =>
  (!room.value && isHost && nameKnown.value) || (!!room.value && !room.value.error.value && (!room.value.connected.value || !s.value)),
)
onMounted(async () => {
  if (props.resume) return
  // Inbjudningslänk och aliaset är känt (även gäster) → rakt in i rummet
  if (props.invite && name.value.trim()) return enter()
  if (!accountsOn) return
  if (isHost && nameKnown.value) return enter()
  if (isGuest.value || name.value) return
  // inloggad på en ny enhet utan sparat alias: hämta det från profilen
  await initAuth()
  const m = await getMe().catch(() => null)
  if (!name.value && m?.profile.name) name.value = m.profile.name
  if ((isHost || props.invite) && nameKnown.value && !room.value) enter()
})

// ---------- Byt alias i lobbyn ----------
const renaming = ref(false)
const newName = ref('')
function startRename() {
  newName.value = me.value?.name ?? name.value
  renaming.value = true
}
function saveRename() {
  const n = newName.value.trim()
  renaming.value = false
  if (!n || !room.value || n === me.value?.name) return
  room.value.rename(n)
  name.value = n
  setWho({ name: n })
  track('renamed', {}, code.value)
  try { localStorage.setItem('ag-name', n) } catch { /* */ }
  if (!isGuest.value) setName(n).catch(() => {})
}

onBeforeUnmount(() => {
  clearInterval(beat)
  stopClip()
  room.value?.leave()
})
</script>

<template>
  <!-- Ansluter: en lugn helskärm med animation (ingen topprad) – "Avbryt" dyker upp om det dröjer -->
  <Loader v-if="connectingView" :text="t('online.connecting')" :cancel-after="6000" @cancel="exitGame()" />
  <div v-else class="topbar">
    <button class="back" @click="exitGame()">{{ t('common.leave') }}</button>
    <span v-if="s && s.round && s.phase !== 'final'" class="muted small">{{ t('common.songOf', { n: s.round, total: s.total }) }}</span>
    <span v-else-if="room" class="muted small">{{ t('online.room', { code }) }}</span>
  </div>

  <p v-if="myTeam && s && s.phase !== 'lobby' && s.phase !== 'final' && !connectingView" class="my-team" :style="{ '--c': TEAM_HEX[myTeam.id] }">
    <span class="dot" />{{ teamName(myTeam.id) }}<template v-if="teamMates.length"> · {{ t('teams.with', { names: teamMates.join(' & ') }) }}</template>
  </p>

  <!-- ANSLUT -->
  <template v-if="!room">
    <h2 v-if="!connectingView">{{ t(isHost ? 'home.host' : 'home.join') }}</h2>
    <form v-if="!(isHost && nameKnown)" class="card stack" @submit.prevent="enter">
      <div v-if="nameKnown" class="playing-as">
        <span>{{ t('online.playingAs', { name: name.trim() }) }}</span>
        <button type="button" class="link" @click="editName = true">{{ t('online.change') }}</button>
      </div>
      <template v-else>
        <div class="name-row">
          <button type="button" id="pick-avatar" class="av-btn" :aria-label="t('avatar.pick')" @click="pickerOpen = true">
            <span>{{ shownAvatar }}</span>
          </button>
          <label class="field grow">{{ t('online.yourName') }}
            <input id="name" v-model="name" type="text" maxlength="16" autocomplete="nickname" :placeholder="t('online.namePlaceholder')" />
          </label>
        </div>
        <AccountLine @profile="emit('profile')" />
      </template>
      <label v-if="!isHost" class="field">{{ t('online.roomCode') }}
        <input id="code" v-model="code" type="text" class="code" :maxlength="CODE_LENGTH" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="1234" @input="code = code.replace(/\D/g, '')" />
      </label>
      <button id="enter" class="btn" :class="{ pink: isHost }" :disabled="!name.trim() || !codeOk">
        {{ t(isHost ? 'online.create' : 'online.join') }}
      </button>
    </form>
  </template>

  <p v-else-if="room.error.value" class="error">{{ t(room.error.value.key, room.error.value.params) }}</p>
  <template v-else-if="!room.connected.value || !s" />

  <div v-if="outdated" class="outdated" role="alert">
    <span>{{ t('update.mismatch') }}</span>
    <button class="btn small" @click="forceUpdate">{{ t('update.button') }}</button>
  </div>

  <Transition name="toast">
    <div v-if="room?.reconnecting.value && !room.error.value" class="toast" role="status">
      <span class="dot" aria-hidden="true" /> {{ t('online.reconnecting') }}
    </div>
  </Transition>

  <template v-if="room && s">
    <!-- LOBBY -->
    <template v-if="s.phase === 'lobby'">
      <section class="card center stack">
        <p class="muted">{{ t('online.roomCode') }}</p>
        <button class="roomcode" @click="copyCode" :aria-label="t('online.copyCode')">{{ code }}</button>
        <div class="invite-row">
          <button id="invite" class="btn" @click="invite">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12 M7 8l5-5 5 5 M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg>
            {{ t('invite.button') }}
          </button>
          <button id="show-qr" class="btn ghost qr-btn" :aria-pressed="showQr" :aria-label="t(showQr ? 'invite.hideQr' : 'invite.qr')" @click="toggleQr">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h2v2h-2z M18 14h2 M14 18h2v2 M18 18h2v2h-2" /></svg>
          </button>
        </div>
        <p v-if="inviteNote" class="small mint-text" role="status">{{ inviteNote }}</p>
        <div v-if="showQr" class="qr-box">
          <QrCode :text="inviteUrl(code)" :size="230" />
        </div>
        <p v-if="!isHost" class="small">{{ t('online.listIs') }} <strong>{{ getList(s.list).flag }} {{ listName(getList(s.list).id) }}</strong></p>
        <p v-if="!isHost && s.teamMode && s.teamMode !== 'off'" class="small">{{ t('teams.mode') }}: <strong>{{ t(`teams.${s.teamMode}` as MessageKey) }}</strong></p>
      </section>
      <section class="card stack">
        <h3>{{ t('online.players', { n: room.present.value.length }) }}</h3>
        <ul class="list">
          <li v-for="p in room.present.value" :key="p.id">
            <button v-if="p.id === me?.id" class="av-mini" :aria-label="t('avatar.pick')" @click="pickerOpen = true">
              <Avatar :id="p.id" :avatar="avatar ?? p.avatar" :size="34" />
            </button>
            <Avatar v-else :id="p.id" :avatar="p.avatar" :size="34" />
            <form v-if="p.id === me?.id && renaming" class="rename" @submit.prevent="saveRename">
              <input v-model="newName" maxlength="16" autofocus :aria-label="t('online.yourName')" @blur="saveRename" />
            </form>
            <strong v-else>{{ p.id === me?.id ? me.name : p.name }}</strong>
            <button v-if="p.id === me?.id && !renaming" class="pen" :aria-label="t('online.change')" @click="startRename">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z M14 6l4 4" /></svg>
            </button>
            <span v-if="p.host" class="tag gold">{{ t('online.host') }}</span>
            <span v-if="p.id === me?.id" class="tag mint">{{ t('common.you') }}</span>
          </li>
        </ul>
      </section>
      <template v-if="isHost">
        <section class="card stack">
          <h3>{{ t('common.songList') }}</h3>
          <ListSelect v-model="list" />
          <div class="row"><h3 class="grow">{{ t('common.songCount') }}</h3><span class="big">{{ count }}</span></div>
          <input id="count" v-model.number="count" type="range" min="10" max="100" step="5" class="plain" :aria-label="t('common.songCount')" />
          <h3>{{ t('online.audio') }}</h3>
          <div class="row">
            <button class="chip" :class="{ on: audioAll }" @click="audioAll = true">{{ t('online.audioAll') }}</button>
            <button class="chip" :class="{ on: !audioAll }" @click="audioAll = false">{{ t('online.audioHost') }}</button>
          </div>
          <div class="h-row">
            <h3>{{ t('teams.mode') }}</h3>
            <button class="info" :class="{ on: info === 'teams' }" :aria-label="t('common.info')" :aria-expanded="info === 'teams'" @click="toggleInfo('teams')">i</button>
          </div>
          <div class="row">
            <button v-for="m in (['off', 'pairs', 'two'] as TeamMode[])" :key="m" class="chip" :class="{ on: teamMode === m }" @click="teamMode = m">{{ t(`teams.${m}` as MessageKey) }}</button>
          </div>
          <p v-if="tooFewForTeams" class="small warn-text">{{ t('teams.tooFew', { n: minPlayersFor(teamMode) }) }}</p>
          <p v-else-if="info === 'teams'" class="muted small help">{{ t('teams.help', { n: minPlayersFor(teamMode) }) }}</p>

          <!-- Mer sällan ändrat: hopfällt, med en sammanfattning av valen -->
          <button id="more-settings" class="more" :aria-expanded="moreOpen" @click="moreOpen = !moreOpen">
            <span class="more-title">{{ t('online.moreSettings') }}</span>
            <span v-if="!moreOpen" class="muted small more-sum">{{ settingsSummary }}</span>
            <svg :class="{ open: moreOpen }" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </button>
          <template v-if="moreOpen">
            <h3>{{ t('online.clipLength') }}</h3>
            <div class="row">
              <button v-for="n in [10, 20, 30]" :key="n" class="chip" :class="{ on: clipSeconds === n }" @click="setClip(n)">{{ t('common.seconds', { n }) }}</button>
            </div>
            <div class="h-row">
              <h3>{{ t('online.whenGuess') }}</h3>
              <button class="info" :class="{ on: info === 'when' }" :aria-label="t('common.info')" :aria-expanded="info === 'when'" @click="toggleInfo('when')">i</button>
            </div>
            <div class="row">
              <button class="chip" :class="{ on: !guessDuring }" @click="setDuring(false)">{{ t('online.after') }}</button>
              <button class="chip" :class="{ on: guessDuring }" @click="setDuring(true)">{{ t('online.during') }}</button>
            </div>
            <p v-if="info === 'when'" class="muted small help">{{ t(guessDuring ? 'online.duringHelp' : 'online.afterHelp') }}</p>
            <h3>{{ t(guessDuring ? 'online.guessTimeDuring' : 'online.guessTimeAfter') }}</h3>
            <div class="row">
              <button v-for="n in [10, 20, 30]" :key="n" class="chip" :class="{ on: guessSeconds === n }" @click="setGuess(n)">{{ t('common.seconds', { n }) }}</button>
            </div>
            <div class="h-row">
              <h3>{{ t('online.tokens') }}</h3>
              <button class="info" :class="{ on: info === 'tokens' }" :aria-label="t('common.info')" :aria-expanded="info === 'tokens'" @click="toggleInfo('tokens')">i</button>
            </div>
            <div class="row">
              <button class="chip" :class="{ on: tokensOn }" @click="tokensOn = true">{{ t('online.on') }}</button>
              <button class="chip" :class="{ on: !tokensOn }" @click="tokensOn = false">{{ t('online.off') }}</button>
            </div>
            <p v-if="info === 'tokens'" class="muted small help">{{ t('online.tokensHelp') }}</p>
          </template>
        </section>
        <button id="start-online" class="btn" :disabled="room.present.value.length < 1" @click="room.hostStart()">{{ t('online.startGame') }}</button>
      </template>
      <p v-else class="center muted">{{ t('online.waitingStart') }}</p>
    </template>

    <!-- LADDAR -->
    <template v-else-if="s.phase === 'loading'">
      <template v-if="s.teams?.length">
        <h2 class="center">{{ t('teams.drawn') }}</h2>
        <TeamStandings :teams="s.teams" :totals="s.totals" :players="s.players" :me-id="me?.id" />
      </template>
      <Vinyl v-else :progress="0" />
      <p class="center muted">{{ t('online.hostLoading') }}</p>
    </template>

    <!-- LYSSNA + GISSA -->
    <template v-else-if="s.phase === 'listen'">
      <Vinyl
        :playing="hearsAudio && elapsed > 0 && progress < 1 && !blocked"
        :progress="progress"
        :label="countdown > 0 ? String(countdown) : ''"
      />
      <div class="center">
        <button v-if="blocked" class="btn pink" @click="startAudio">{{ t('common.tapToPlay') }}</button>
        <p v-else-if="countdown > 0" class="muted">{{ t('online.startsIn', { n: countdown }) }}</p>
        <p v-else-if="guessOpen" class="muted">
          {{ progress < 1 ? t(hearsAudio ? 'online.listenGuess' : 'online.listenSpeakerGuess') + ' ' : '' }}{{ t('online.secondsLeft', { n: guessLeft }) }}
        </p>
        <p v-else class="muted">{{ t(hearsAudio ? 'online.listen' : 'online.listenSpeaker') }}</p>
      </div>
      <section v-if="inGame && !locked" class="card stack">
        <div v-if="tokensActive" class="token-bar">
          <span class="coins" :aria-label="`${t('online.tokens')}: ${myTokens}`"><Coin /> {{ myTokens }}</span>
          <button id="token-hint" class="tok" :class="{ used: !!hintNow }" :disabled="!myTokens || usedNow" @click="room.useToken('hint')">
            <span class="ic" aria-hidden="true">?</span>{{ t('tokens.hint') }}
          </button>
          <button id="token-double" class="tok" :class="{ used: doubleNow }" :disabled="!myTokens || usedNow" @click="room.useToken('double')">
            <span class="ic" aria-hidden="true">2×</span>{{ t('tokens.double') }}
          </button>
        </div>
        <p v-if="hintNow" class="token-note"><span class="ic" aria-hidden="true">?</span>{{ t('tokens.hintIs', { from: hintNow.from, to: hintNow.to }) }}</p>
        <p v-if="doubleNow" class="token-note"><span class="ic" aria-hidden="true">2×</span>{{ t('tokens.doubleOn') }}</p>
        <YearSlider v-model="year" @interact="touched = true" />
        <button id="lock" class="btn" :disabled="!canLock" @click="lock">{{ lockLabel }}</button>
      </section>
      <section v-else-if="inGame" class="card center stack">
        <p v-if="doubleNow" class="token-note"><span class="ic" aria-hidden="true">2×</span>{{ t('tokens.doubleOn') }}</p>
        <p>{{ t('online.youGuessed') }} <strong>{{ room.myGuess.value?.year }}</strong></p>
        <p class="muted small">{{ t('online.waitingOthers') }}</p>
        <button v-if="canUndo" id="token-undo" class="tok undo" @click="room.useToken('undo')">
          <span class="ic" aria-hidden="true">↺</span>{{ t('tokens.undo') }} · <Coin :size="14" /> 1
        </button>
      </section>
      <p v-else class="center muted">{{ t('online.matchStarted') }}</p>
    </template>

    <!-- AVSLÖJANDE -->
    <template v-else-if="s.phase === 'reveal' && s.reveal">
      <Vinyl :artwork="s.reveal.artwork" />
      <div class="center stack answer">
        <div class="big-year">{{ s.reveal.y }}</div>
        <h3>{{ s.reveal.t }}</h3>
        <p class="muted">{{ s.reveal.a }}</p>
        <p v-if="s.reveal.f" class="film">🎬 {{ s.reveal.f }}</p>
      </div>
      <ul class="list">
        <li v-for="r in revealRows" :key="r.id">
          <Avatar :id="r.id" :avatar="r.avatar" :size="30" :team="teamOf(s.teams, r.id)?.id" />
          <strong>{{ r.name }}</strong>
          <span class="muted">{{ r.g ?? t('online.noGuess') }}<small v-if="r.auto" :title="t('online.notDoneTitle')"> · {{ t('online.notDone') }}</small></span>
          <span class="tag" :class="{ gold: r.diff != null && r.diff <= 2 }">{{ t(verdict(r.diff)) }}</span>
          <span class="pts"><small v-if="s.reveal.doubled?.[r.id]" class="x2" :title="t('tokens.doubled')">2× </small>+{{ r.pts }}<small v-if="r.bonus" class="muted" :title="t('online.speedBonus')"> ⚡{{ r.bonus }}</small></span>
        </li>
      </ul>
      <h3>{{ t('common.standings') }}</h3>
      <div v-if="s.tokensOn" class="standings-head">
        <span class="muted small">{{ myTokens || !inGame ? t('tokens.peekHelp') : t('tokens.noneLeft') }}</span>
        <span v-if="inGame" class="coins"><Coin /> {{ myTokens }}</span>
      </div>
      <TeamStandings v-if="s.teams?.length" :teams="s.teams" :totals="s.totals" :players="s.players" :me-id="me?.id" />
      <Standings
        :players="s.players" :totals="s.totals" :me-id="me?.id"
        :hidden="!!s.tokensOn" :peeked="peekedNow" :can-peek="inGame && myTokens > 0"
        @peek="room.useToken('peek', $event)"
      />
      <div v-if="s.tokensOn && mine?.lastPeek" class="last-peek">
        <span class="muted small">{{ t('tokens.lastPeek') }}</span>
        <strong>{{ t('tokens.peekRow', { place: mine.lastPeek.place, name: mine.lastPeek.name, points: mine.lastPeek.total, round: mine.lastPeek.round }) }}</strong>
      </div>
      <button v-if="isHost" id="next" class="btn" @click="s.round >= s.total ? room.hostFinal() : room.hostNext()">
        {{ s.round >= s.total ? (finalLeft ? t('common.showFinalIn', { n: finalLeft }) : t('common.showFinal')) : t('common.nextSong') }}
      </button>
      <p v-else-if="finalLeft" class="center muted">{{ t('online.finalSoon', { n: finalLeft }) }}</p>
      <p v-else class="center muted">{{ t('online.waitingHost') }}</p>
    </template>

    <!-- SLUT -->
    <template v-else-if="s.phase === 'final'">
      <FinalResults :players="s.players" :totals="s.totals" :teams="s.teams" :me-id="me?.id" :sound="hearsAudio" :share="inGame ? shareInfo : undefined" />
      <section v-if="accountsOn && isGuest && inGame && me" class="card stack save-card">
        <strong>{{ t('account.finalPrompt', { n: s.totals[me.id] ?? 0 }) }}</strong>
        <p class="muted small">{{ t('account.finalPromptText') }}</p>
        <button class="btn" @click="loginOpen = true">{{ t('account.login') }}</button>
      </section>
      <AuthSheet v-if="loginOpen" @close="loginOpen = false" />
      <p class="muted small center">{{ t('online.finalNote') }}</p>
      <button v-if="isHost" class="btn" @click="room.hostAgain()">{{ t('online.again') }}</button>
      <button class="btn ghost" @click="exitGame()">{{ t('common.toStart') }}</button>
    </template>
  </template>
  <AvatarPicker v-if="pickerOpen" :current="avatar ?? me?.avatar" @pick="pickAvatar" @close="pickerOpen = false" />
</template>

<style scoped>
.h-row { display: flex; align-items: center; gap: 8px; }
.info {
  width: 24px; height: 24px; border-radius: 50%; border: 1.5px solid var(--muted); background: transparent; color: var(--muted);
  font: italic 700 13px Georgia, serif; display: grid; place-items: center; cursor: pointer; padding: 0; flex: none;
}
.info.on { border-color: var(--gold); color: var(--gold); }
.help { margin: -2px 0 0; }
.warn-text { color: var(--pink); margin: 0; font-weight: 700; }
.more {
  display: flex; align-items: center; gap: 10px; width: 100%; margin-top: 6px; padding: 14px 0 4px;
  border: 0; border-top: 1px solid var(--line); background: none; color: var(--ink); cursor: pointer; text-align: left;
}
.more-title { font: 800 16px Inter, sans-serif; flex: none; }
.more-sum { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; }
.more svg { width: 20px; height: 20px; flex: none; fill: none; stroke: var(--muted); stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; transition: transform .2s; margin-left: auto; }
.more svg.open { transform: rotate(180deg); }
.invite-row { display: grid; grid-template-columns: 1fr auto; gap: 10px; }
.invite-row .btn { display: flex; align-items: center; justify-content: center; gap: 10px; }
.invite-row svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.qr-btn { width: 56px; padding: 0; }
.qr-btn[aria-pressed='true'] { box-shadow: inset 0 0 0 2px var(--gold); color: var(--gold); }
.qr-box { display: flex; flex-direction: column; align-items: center; gap: 8px; }
.qr-box p { margin: 0; }
.mint-text { color: var(--mint); margin: 0; font-weight: 700; }
.name-row { display: flex; align-items: flex-end; gap: 12px; }
.av-btn {
  width: 56px; height: 56px; flex: none; border-radius: 50%; border: 2px dashed var(--line); background: var(--bg2);
  font-size: 30px; cursor: pointer; display: grid; place-items: center; padding: 0;
}
.av-mini { background: none; border: 0; padding: 0; cursor: pointer; border-radius: 50%; box-shadow: 0 0 0 2px var(--gold); }
.my-team { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700; color: var(--c); margin: -6px 0 0; }
.my-team .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--c); }
.rename { flex: 1; }
.rename input { min-height: 38px; padding: 4px 10px; font-weight: 800; }
.pen { background: none; border: 0; padding: 4px; cursor: pointer; color: var(--muted); display: grid; place-items: center; }
.pen svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.playing-as { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-weight: 700; }
.playing-as .link { background: none; border: 0; color: var(--gold); font: 800 14px Inter, sans-serif; cursor: pointer; padding: 6px 0; }
.save-card { border: 2px solid var(--gold); gap: 8px; }
.outdated {
  display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 14px;
  background: rgba(255, 92, 138, .15); border: 1.5px solid var(--pink); font-size: 14px;
}
.outdated .btn { flex: none; width: auto; min-height: 38px; }
/* Tokens – enkelt och lugnt: ett mynt, två små knappar */
.token-bar { display: flex; align-items: center; gap: 8px; }
.coins { display: inline-flex; align-items: center; gap: 6px; font: 800 15px Inter, sans-serif; color: var(--gold); margin-right: auto; }
.tok {
  display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px 0 6px; border-radius: 999px;
  border: 1.5px solid var(--line); background: transparent; color: var(--ink); font: 700 14px Inter, sans-serif; cursor: pointer;
}
.tok:active { background: var(--bg2); }
.tok:disabled { opacity: .4; cursor: default; }
.tok.used { opacity: 1; border-color: var(--gold); color: var(--gold); }
.tok.undo { align-self: center; gap: 6px; }
.ic {
  display: inline-grid; place-items: center; min-width: 22px; height: 22px; padding: 0 4px; border-radius: 999px;
  background: var(--gold); color: #15112b; font: 800 11px Inter, sans-serif;
}
.token-note { margin: 0; display: flex; align-items: center; justify-content: center; gap: 8px; color: var(--gold); font-weight: 700; font-size: 15px; }
.x2 { color: var(--gold); font-weight: 800; }
.standings-head { display: flex; align-items: center; gap: 10px; justify-content: space-between; margin-top: -6px; }
.standings-head .coins { margin-right: 0; flex: none; }
.last-peek { display: flex; flex-direction: column; gap: 2px; padding: 10px 14px; border-radius: 14px; background: rgba(255, 181, 71, .08); }
.toast {
  position: fixed; left: 50%; bottom: calc(16px + env(safe-area-inset-bottom)); transform: translateX(-50%);
  display: flex; align-items: center; gap: 10px; z-index: 10; max-width: calc(100% - 32px);
  padding: 10px 16px; border-radius: 999px; background: rgba(21, 17, 43, .92); color: var(--ink);
  font-size: 14px; box-shadow: 0 6px 20px rgba(0,0,0,.4); white-space: nowrap;
}
.toast .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--gold); animation: pulse 1s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .25; } }
.toast-enter-active, .toast-leave-active { transition: opacity .25s, transform .25s; }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translate(-50%, 12px); }
.roomcode {
  background: none; border: 0; cursor: pointer; color: var(--gold);
  font: 800 clamp(48px, 16vw, 68px)/1 Unbounded, sans-serif; letter-spacing: .12em;
}
.big { font: 800 28px Unbounded, sans-serif; color: var(--gold); }
.answer { gap: 6px; }
input.plain { width: 100%; accent-color: var(--gold); height: 36px; }
</style>
