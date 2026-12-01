<script setup lang="ts">
import { track } from '../lib/analytics'
import { computed, onMounted, ref, watch } from 'vue'
import AuthSheet from '../components/AuthSheet.vue'
import Loader from '../components/Loader.vue'
import Avatar from '../components/Avatar.vue'
import AvatarPicker from '../components/AvatarPicker.vue'
import { loadAvatar, saveAvatar } from '../lib/avatar'
import { TEAM_HEX } from '../lib/teams'
import type { TeamColor } from '../lib/game'
import { accountsOn, auth, initAuth, isGuest, pending, signOut } from '../lib/auth'
import { deleteAccount, follow, getBoard, getMe, setAvatar, setCode, setName, unfollow, type BoardRow, type Me } from '../lib/account'
import { achievements, summarize } from '../lib/stats'
import { getList } from '../lib/songs'
import { listName, locale, t, type MessageKey } from '../i18n'

const emit = defineEmits<{ exit: [] }>()
type Tab = 'history' | 'stats' | 'board' | 'friends'
const tab = ref<Tab>('history')
const me = ref<Me | null>(null)
const loading = ref(true)
const failed = ref(false)
const login = ref(false)

async function load() {
  loading.value = true
  failed.value = false
  try {
    await initAuth()
    me.value = await getMe()
    name.value = me.value.profile.name ?? ''
  } catch (e) {
    // inget konto alls (t.ex. gästkonton avstängda) → visa en tom gästprofil med inloggning
    if ((e as Error).message === 'no_account') {
      me.value = { profile: { name: null, code: null, registered: false, email: null }, history: [], friends: [] }
    } else failed.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)
// inloggning/utloggning byter konto → ladda om
watch(() => auth.user?.id, (a, b) => { if (a && b && a !== b) load() })

const summary = computed(() => summarize(me.value?.history ?? []))
const badges = computed(() => achievements(me.value?.history ?? []))
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(locale.value, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// ---------- Namn ----------
const name = ref('')
const savingName = ref(false)
async function saveName() {
  if (!name.value.trim()) return
  savingName.value = true
  try {
    await setName(name.value)
    if (me.value) me.value.profile.name = name.value.trim()
    try { localStorage.setItem('ag-name', name.value.trim()) } catch { /* */ }
  } finally {
    savingName.value = false
  }
}

// ---------- Topplista ----------
const scope = ref<'week' | 'friends'>('week')
const board = ref<BoardRow[] | null>(null)
async function loadBoard() {
  board.value = null
  try {
    board.value = (await getBoard(scope.value)).rows
  } catch {
    board.value = []
  }
}
watch([tab, scope], () => { if (tab.value === 'board') loadBoard() })
watch(tab, (tb) => track('profile_tab', { tab: tb }))

// ---------- Vänner ----------
const friendCode = ref('')
const friendMsg = ref('')
async function addFriend() {
  const code = friendCode.value.trim().replace(/^@/, '').toUpperCase()
  if (code.length < 3) return
  try {
    const r = await follow(code)
    friendMsg.value = t('profile.friendAdded', { name: r.name ?? code })
    friendCode.value = ''
    await load()
  } catch {
    friendMsg.value = t('profile.friendNotFound')
  }
}
async function removeFriend(id: string) {
  await unfollow(id).catch(() => {})
  if (me.value) me.value.friends = me.value.friends.filter((f) => f.id !== id)
}
// ---------- Egen vänkod (användarnamn) ----------
const editingCode = ref(false)
const codeInput = ref('')
const codeMsg = ref('')
/** Visas som @namn (lagras med versaler, jämförs utan skillnad på stora/små bokstäver) */
const handle = (c: string | null | undefined) => (c ? '@' + c.toLowerCase() : '–')
function startCode() {
  codeInput.value = (me.value?.profile.code ?? '').toLowerCase()
  codeMsg.value = ''
  editingCode.value = true
}
async function saveCode() {
  const c = codeInput.value.trim().replace(/^@/, '')
  if (!/^[A-Za-z0-9_]{3,16}$/.test(c)) {
    codeMsg.value = t('profile.codeRules')
    return
  }
  try {
    const r = await setCode(c)
    if (me.value) me.value.profile.code = r.code
    editingCode.value = false
    codeMsg.value = ''
  } catch (e) {
    codeMsg.value = t((e as Error).message === 'taken' ? 'profile.codeTaken' : 'profile.loadError')
  }
}
const copied = ref(false)
async function shareCode() {
  const code = me.value?.profile.code
  if (!code) return
  const text = t('profile.shareText', { code: handle(code) })
  try {
    if (navigator.share) await navigator.share({ text })
    else {
      await navigator.clipboard.writeText(text)
      copied.value = true
      setTimeout(() => (copied.value = false), 1500)
    }
  } catch { /* avbröt */ }
}

// ---------- Konto ----------
async function logout() {
  await signOut()
  await load()
}
async function remove() {
  if (!confirm(t('profile.deleteConfirm'))) return
  try {
    await deleteAccount()
  } finally {
    await signOut()
    await load()
  }
}
// ---------- Avatar ----------
const picker = ref(false)
const myAvatar = computed(() => me.value?.profile.avatar ?? loadAvatar() ?? null)
async function pick(a: string) {
  picker.value = false
  saveAvatar(a)
  if (me.value) me.value.profile.avatar = a
  await setAvatar(a).catch(() => {})
}
const teamColor = (id: string | null | undefined) => (id ? TEAM_HEX[id as TeamColor] : undefined)
const stats = computed(() => {
  const s = summary.value
  return [
    ['profile.games', s.games],
    ['profile.wins', s.wins],
    ['profile.winRate', `${Math.round(s.winRate * 100)}%`],
    ['profile.avgPoints', s.avgPoints],
    ['profile.bestScore', s.bestScore],
    ['profile.avgDiff', s.avgDiff ?? '–'],
    ['profile.exact', s.exact],
    ['profile.bestStreak', s.bestStreak],
  ] as [MessageKey, string | number][]
})
</script>

<template>
  <Loader v-if="accountsOn && loading && !me" :cancel-after="8000" @cancel="emit('exit')" />
  <div v-else class="topbar"><button class="back" @click="emit('exit')">{{ t('common.exit') }}</button></div>

  <p v-if="!accountsOn" class="muted center">{{ t('profile.unavailable') }}</p>
  <template v-else-if="loading && !me" />
  <p v-else-if="failed" class="error">{{ t('profile.loadError') }}</p>

  <template v-else-if="me">
    <header class="head">
      <button class="avatar-btn" :aria-label="t('avatar.pick')" @click="picker = true">
        <Avatar :id="auth.user?.id ?? 'me'" :avatar="myAvatar" :size="60" />
        <span class="edit" aria-hidden="true">✎</span>
      </button>
      <div class="grow">
        <form class="row name-row" @submit.prevent="saveName">
          <input v-model="name" maxlength="16" :aria-label="t('profile.name')" :placeholder="t('profile.name')" class="grow" />
          <button v-if="name.trim() && name.trim() !== (me.profile.name ?? '')" class="chip on" :disabled="savingName">{{ t('profile.save') }}</button>
        </form>
        <p class="muted small">{{ isGuest ? t('account.guest') : me.profile.email ?? '' }}</p>
      </div>
    </header>

    <section v-if="isGuest && pending.value" class="card stack guest">
      <p>✉️ {{ t('account.pendingNote', { email: pending.value.email }) }}</p>
      <button class="btn" @click="login = true">{{ t('account.enterCode') }}</button>
    </section>
    <section v-else-if="isGuest" class="card stack guest">
      <p>{{ t('profile.guestNote') }}</p>
      <button class="btn" @click="login = true">{{ t('account.login') }}</button>
    </section>

    <nav class="tabs" role="tablist">
      <button v-for="tb in (['history', 'stats', 'board', 'friends'] as Tab[])" :key="tb" role="tab" class="chip" :class="{ on: tab === tb }" :aria-selected="tab === tb" @click="tab = tb">
        {{ t(`profile.tab${tb[0].toUpperCase()}${tb.slice(1)}` as MessageKey) }}
      </button>
    </nav>

    <!-- HISTORIK -->
    <section v-if="tab === 'history'" class="stack">
      <p v-if="!me.history.length" class="muted center">{{ t('profile.noGames') }}</p>
      <ul v-else class="list hist">
        <li v-for="h in me.history" :key="h.id">
          <span class="medal">{{ h.players < 2 ? '🎧' : (['🥇', '🥈', '🥉'][(h.place ?? 9) - 1] ?? '🎵') }}</span>
          <div class="grow">
            <strong>{{ h.players < 2 ? t('profile.solo') : t('profile.place', { n: h.place ?? '–', of: h.players }) }}</strong>
            <p v-if="h.team" class="small team-line" :style="{ color: teamColor(h.team) }">{{ t('profile.teamPlace', { team: t(`team.${h.team}` as MessageKey), n: h.teamPlace ?? '–' }) }}</p>
            <p class="muted small">{{ fmtDate(h.at) }} · {{ getList(h.list ?? undefined).flag }} {{ listName(getList(h.list ?? undefined).id) }} · {{ t('profile.exactShort', { n: h.exact }) }}</p>
          </div>
          <span class="pts">{{ t('profile.points', { n: h.total }) }}</span>
        </li>
      </ul>
    </section>

    <!-- STATISTIK + UTMÄRKELSER -->
    <section v-else-if="tab === 'stats'" class="stack">
      <div class="grid">
        <div v-for="[k, v] in stats" :key="k" class="tile">
          <span class="v">{{ v }}</span>
          <span class="muted small">{{ t(k) }}</span>
        </div>
      </div>
      <h3>{{ t('profile.achievements') }}</h3>
      <ul class="badges">
        <li v-for="b in badges" :key="b.id" :class="{ done: b.done }">
          <span class="icon">{{ b.icon }}</span>
          <div class="grow">
            <strong>{{ t(`ach.${b.id}` as MessageKey) }}</strong>
            <p class="muted small">{{ t(`ach.${b.id}.d` as MessageKey) }}</p>
            <div v-if="!b.done" class="bar"><span :style="{ width: b.progress * 100 + '%' }" /></div>
          </div>
        </li>
      </ul>
    </section>

    <!-- TOPPLISTA -->
    <section v-else-if="tab === 'board'" class="stack">
      <div class="row">
        <button class="chip" :class="{ on: scope === 'week' }" @click="scope = 'week'">{{ t('profile.week') }}</button>
        <button class="chip" :class="{ on: scope === 'friends' }" @click="scope = 'friends'">{{ t('profile.friendsBoard') }}</button>
      </div>
      <p v-if="isGuest && scope === 'week'" class="muted small">{{ t('profile.boardGuest') }}</p>
      <Loader v-if="board === null" inline />
      <p v-else-if="!board.length" class="muted center">{{ t('profile.boardEmpty') }}</p>
      <ol v-else class="list">
        <li v-for="(r, i) in board" :key="r.user_id" :class="{ me: r.me }">
          <span class="place">{{ i + 1 }}</span>
          <Avatar :id="r.user_id" :avatar="r.avatar" :size="32" />
          <div class="grow">
            <strong>{{ r.name ?? '–' }}</strong>
            <p class="muted small">{{ t('profile.boardMeta', { n: r.games, best: r.best }) }}</p>
          </div>
          <span class="pts">{{ t('profile.points', { n: r.points }) }}</span>
        </li>
      </ol>
    </section>

    <!-- VÄNNER -->
    <section v-else class="stack">
      <div class="card stack code-card">
        <span class="muted small">{{ t('profile.yourCode') }}</span>
        <form v-if="editingCode" class="row code-edit" @submit.prevent="saveCode">
          <span class="at">@</span>
          <input v-model="codeInput" class="grow" maxlength="16" autocapitalize="none" autocorrect="off" spellcheck="false" :aria-label="t('profile.yourCode')" />
          <button class="chip on">{{ t('profile.save') }}</button>
        </form>
        <div v-else class="row">
          <strong class="code grow">{{ handle(me.profile.code) }}</strong>
          <button class="pen-btn" :aria-label="t('online.change')" @click="startCode">✎</button>
          <button class="chip on" @click="shareCode">{{ copied ? t('profile.copied') : t('profile.share') }}</button>
        </div>
        <p v-if="codeMsg" class="small error-text">{{ codeMsg }}</p>
        <p v-else-if="editingCode" class="muted small">{{ t('profile.codeRules') }}</p>
      </div>
      <form class="row" @submit.prevent="addFriend">
        <input v-model="friendCode" class="grow code-input" maxlength="17" autocapitalize="none" autocomplete="off" :placeholder="t('profile.friendCode')" :aria-label="t('profile.friendCode')" />
        <button class="btn add" :disabled="friendCode.trim().replace(/^@/, '').length < 3">{{ t('profile.add') }}</button>
      </form>
      <p v-if="friendMsg" class="small">{{ friendMsg }}</p>
      <p v-if="!me.friends.length" class="muted center">{{ t('profile.noFriends') }}</p>
      <ul v-else class="list">
        <li v-for="f in me.friends" :key="f.id">
          <Avatar :id="f.id" :avatar="f.avatar" :size="38" />
          <div class="grow">
            <strong>{{ f.name ?? f.code }}</strong>
            <p class="muted small">{{ t('profile.weekPoints', { n: f.week }) }}</p>
          </div>
          <button class="chip" @click="removeFriend(f.id)">{{ t('profile.remove') }}</button>
        </li>
      </ul>
    </section>

    <div class="spacer" />
    <div v-if="!isGuest" class="row account-actions">
      <button class="btn ghost grow" @click="logout">{{ t('profile.signOut') }}</button>
      <button class="danger" @click="remove">{{ t('profile.delete') }}</button>
    </div>
  </template>

  <AuthSheet v-if="login" @close="login = false" />
  <AvatarPicker v-if="picker" :current="myAvatar ?? undefined" @pick="pick" @close="picker = false" />
</template>

<style scoped>
.head { display: flex; align-items: center; gap: 14px; }
.avatar {
  width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center; flex: none;
  background: var(--gold); color: #15112b; font: 800 24px Unbounded, sans-serif;
}
.avatar-btn { position: relative; background: none; border: 0; padding: 0; cursor: pointer; flex: none; }
.avatar-btn .edit {
  position: absolute; right: -2px; bottom: -2px; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center;
  background: var(--gold); color: #15112b; font-size: 12px; font-weight: 800;
}
.team-line { font-weight: 700; margin: 0; }
.avatar.sm { width: 38px; height: 38px; font-size: 16px; background: var(--bg2); color: var(--ink); border: 2px solid var(--line); }
.name-row { flex-wrap: nowrap; }
.name-row input { font: 800 20px Unbounded, sans-serif; background: transparent; border: 0; border-bottom: 2px solid var(--line); border-radius: 0; padding: 4px 0; min-height: 0; }
.name-row input:focus { outline: none; border-color: var(--gold); }
.guest { border: 2px solid var(--gold); }
.tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.tabs .chip { padding: 0 4px; font-size: 14px; justify-content: center; text-align: center; }
.hist li, .list li { display: flex; align-items: center; gap: 12px; }
.medal { font-size: 26px; width: 32px; text-align: center; }
.pts { font: 800 16px Unbounded, sans-serif; color: var(--gold); white-space: nowrap; }
.list li.me { box-shadow: inset 0 0 0 2px var(--gold); border-radius: 12px; }
.grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.tile { background: var(--bg2); border: 1.5px solid var(--line); border-radius: 16px; padding: 14px; display: flex; flex-direction: column; gap: 2px; }
.tile .v { font: 800 24px Unbounded, sans-serif; color: var(--ink); }
.badges { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.badges li { display: flex; gap: 12px; align-items: center; padding: 12px; border-radius: 16px; background: var(--bg2); border: 1.5px solid var(--line); opacity: .55; }
.badges li.done { opacity: 1; border-color: var(--gold); }
.badges .icon { font-size: 28px; filter: grayscale(1); }
.badges li.done .icon { filter: none; }
.bar { height: 6px; border-radius: 3px; background: var(--line); margin-top: 6px; overflow: hidden; }
.bar span { display: block; height: 100%; background: var(--gold); }
.code { font: 800 22px Unbounded, sans-serif; color: var(--gold); overflow: hidden; text-overflow: ellipsis; }
.pen-btn { background: none; border: 0; color: var(--muted); font-size: 18px; cursor: pointer; padding: 6px; }
.code-edit { flex-wrap: nowrap; }
.code-edit .at { font: 800 22px Unbounded, sans-serif; color: var(--gold); }
.error-text { color: var(--pink); }
.code-input { font-weight: 800; }
.add { min-height: 52px; padding: 0 18px; width: auto; flex: none; }
.account-actions { flex-wrap: nowrap; }
.danger { background: none; border: 0; color: var(--pink); font: 700 14px Inter, sans-serif; cursor: pointer; padding: 12px; }
form.row { flex-wrap: nowrap; }
</style>
