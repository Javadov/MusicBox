<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { TEAM_HEX } from '../lib/teams'

// ---------- Data från /api/admin ----------
interface RosterEntry { id: string; name: string | null; avatar: string | null; online: boolean; total: number | null; team: string | null }
interface LiveRoom {
  room: string; updated_at: string; phase: string | null; round: number | null; total: number | null
  players: number | null; online: number | null; list: string | null; lang: string | null; v: string | null
  roster: RosterEntry[] | null; country: string | null; team_mode: string | null
}
interface Device {
  device: string; first_seen: string; last_seen: string; active: boolean; sessions: number; events: number
  user_id: string | null; name: string | null; avatar: string | null; registered: boolean | null
  country: string | null; region: string | null; city: string | null; os: string | null; standalone: boolean | null
  lang: string | null; v: string | null; view: string | null; room: string | null
}
interface MatchRow {
  name: string | null; total: number | null; place: number | null; exact: number | null; team: string | null; teamPlace: number | null
  avatar: string | null; registered: boolean; code: string | null; device: string | null; country: string | null; city: string | null
}
interface Match { id: string; room: string | null; list: string | null; songs: number | null; players: number | null; finished_at: string; rows: MatchRow[] }
interface Ev { at: string; type: string; room: string | null; device?: string | null; name?: string | null; country?: string | null; data: Record<string, unknown> }
interface Stats {
  devices: number
  funnel: { opened: number; entered: number; hosted: number; logged_in: number } | null
  counts: Record<string, number>
  dist: Record<string, Record<string, number>>
  games: { avgPlayers: number | null; avgSongs: number | null; avgMinutes: number | null }
  perDay: { day: string; devices: number; games: number; finished: number; problems: number }[]
  recent: Ev[]
}
interface Payload {
  now: string; days: number; stats: Stats; live: LiveRoom[]
  online: Device[]; people: Device[]; newDevices: number; matches: Match[]
  matchesError?: string | null
  matchInfo?: { total?: number; last?: string | null; error?: string }
}

const TOKEN_KEY = 'ag-admin'
const token = ref(localStorage.getItem(TOKEN_KEY) ?? '')
const input = ref('')
const days = ref(1)
const data = ref<Payload | null>(null)
const error = ref('')
const loading = ref(false)

type Tab = 'live' | 'people' | 'matches' | 'stats' | 'events'
const TABS: { id: Tab; label: string }[] = [
  { id: 'live', label: 'Live' }, { id: 'people', label: 'Spelare' }, { id: 'matches', label: 'Matcher' },
  { id: 'stats', label: 'Statistik' }, { id: 'events', label: 'Händelser' },
]
const tab = ref<Tab>((localStorage.getItem('ag-admin-tab') as Tab) || 'live')
function setTab(t: Tab) {
  tab.value = t
  try { localStorage.setItem('ag-admin-tab', t) } catch { /* */ }
}

async function api<T>(query: string): Promise<T> {
  const res = await fetch(`/api/admin?${query}`, { headers: { 'x-admin-token': token.value } })
  const body = await res.json().catch(() => ({ error: `Servern svarade ${res.status}` }))
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY)
    token.value = ''
  }
  if (!res.ok) throw new Error(body.error ?? res.statusText)
  return body as T
}
async function load() {
  if (!token.value) return
  loading.value = true
  try {
    data.value = await api<Payload>(`days=${days.value}`)
    error.value = ''
    if (person.value) openPerson(person.value.id, true)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}
function login() {
  token.value = input.value.trim()
  localStorage.setItem(TOKEN_KEY, token.value)
  load()
}
function logout() {
  localStorage.removeItem(TOKEN_KEY)
  token.value = ''
  data.value = null
}
function setDays(d: number) {
  days.value = d
  load()
}
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  load()
  timer = setInterval(load, 15_000) // uppdateras av sig själv
})
onBeforeUnmount(() => clearInterval(timer))

// ---------- En person (telefon) ----------
interface PersonData { device: Device | null; events: Ev[]; matches: Match[] }
const person = ref<{ id: string; data: PersonData | null; error: string } | null>(null)
async function openPerson(id: string | null, quiet = false) {
  if (!id) return
  if (!quiet) person.value = { id, data: null, error: '' }
  try {
    const d = await api<PersonData>(`device=${encodeURIComponent(id)}`)
    if (person.value?.id === id) person.value = { id, data: d, error: '' }
  } catch (e) {
    if (person.value?.id === id && !quiet) person.value = { id, data: null, error: e instanceof Error ? e.message : String(e) }
  }
}
const closePerson = () => (person.value = null)
/** Händelserna grupperade per dag (nyast först) */
const personDays = computed(() => {
  const out: { day: string; events: Ev[] }[] = []
  for (const e of person.value?.data?.events ?? []) {
    const day = new Date(e.at).toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })
    if (out[out.length - 1]?.day !== day) out.push({ day, events: [] })
    out[out.length - 1].events.push(e)
  }
  return out
})

// ---------- Hjälpare ----------
const regionNames = (() => { try { return new Intl.DisplayNames(['sv'], { type: 'region' }) } catch { return null } })()
const flag = (cc: string | null | undefined) =>
  cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '🌐'
const countryName = (cc: string | null | undefined) => {
  if (!cc || cc === '?') return 'Okänt land'
  try { return regionNames?.of(cc) ?? cc } catch { return cc }
}
const placeOf = (d: { city?: string | null; country?: string | null }) =>
  [d.city, countryName(d.country)].filter(Boolean).join(', ')
const ago = (iso: string) => {
  const sec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000))
  if (sec < 60) return `${sec} s`
  if (sec < 3600) return `${Math.round(sec / 60)} min`
  if (sec < 172800) return `${Math.round(sec / 3600)} h`
  return `${Math.round(sec / 86400)} d`
}
const time = (iso: string) => new Date(iso).toLocaleString('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const clock = (iso: string) => new Date(iso).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)} %` : '–')
const teamHex = (id: string | null | undefined) => (id ? (TEAM_HEX as Record<string, string>)[id] : undefined)
const displayName = (d: { name?: string | null }) => d.name || 'Utan namn'

// Etiketter på svenska
const LABELS: Record<string, string> = {
  ios: 'iPhone/iPad', android: 'Android', desktop: 'Dator', app: 'Installerad app', browser: 'Webbläsare',
  sv: 'Svenska', en: 'Engelska', tr: 'Turkiska', az: 'Azerbajdzjanska',
  international: 'Internationell', english: 'Engelska', svenska: 'Svenska', turkce: 'Türkçe', azerbaycanca: 'Azərbaycanca', soundtracks: 'Soundtracks',
  hint: 'Ledtråd', double: 'Dubbla poäng', undo: 'Ändra gissning', peek: 'Kika',
  'err.noRoom': 'Hittade inget rum', 'err.noContact': 'Ingen kontakt med servern', 'err.connect': 'Kunde inte ansluta',
  'err.noSupabase': 'Supabase saknas', 'err.list': 'Låtlistan laddades inte', 'err.clips': 'Inga ljudklipp',
  audio_blocked: 'Ljudet blockerat (tryck för att spela)', outdated: 'Gammal appversion',
  lobby: 'Lobby', loading: 'Laddar låt', listen: 'Under låten', reveal: 'Svaret visas', final: 'Slutresultat',
  ios_shown: 'iPhone: instruktion visad', button_shown: 'Android: knapp visad', inapp_shown: 'Inbyggd webbläsare',
  accepted: 'Installerade', declined: 'Avböjde', dismissed: 'Stängde rutan',
  home: 'Startsidan', daily: 'Dagens 5 låtar', host: 'Skapa rum', join: 'Gå med', profile: 'Profil', local: 'En mobil',
  off: 'Inget lagläge', pairs: 'Två och två', two: 'Två lag',
  'login_start:google': 'Tryckte Google', 'login_start:apple': 'Tryckte Apple', 'login:google': 'Inloggad med Google',
  'login:apple': 'Inloggad med Apple', 'login:email': 'Inloggad med e-post', 'otp_sent:new_email': 'Kod skickad (ny e-post)',
  'otp_sent:existing_email': 'Kod skickad (befintligt konto)', 'otp_failed:send': 'Kunde inte skicka kod',
  'otp_failed:verify': 'Fel kod', keep_playing: 'Spelade vidare före koden', logout: 'Loggade ut',
  direct: 'Öppnade själv', invite: 'Inbjudningslänk', card: 'Resultatkort', push: 'Notis', link: 'Länk / QR', typed: 'Skrev koden',
  'invite:shared': 'Delade länken', 'invite:copied': 'Kopierade länken', 'invite:qr': 'Visade QR-kod', 'invite:cancelled': 'Avbröt delning',
  'share_result:share': 'Delade resultatkort', 'share_result:download': 'Sparade resultatkort',
  name: 'Bytte namn', avatar: 'Bytte avatar', code: 'Bytte vänkod', follow: 'La till vän', unfollow: 'Tog bort vän', delete: 'Raderade kontot',
}
const label = (k: string) => LABELS[k] ?? k

/** Händelserna i klartext */
const EVENT: Record<string, { icon: string; text: (d: Record<string, unknown>) => string; warn?: boolean }> = {
  app_open: {
    icon: '📱',
    text: (d) => `Öppnade appen${d.standalone ? ' (installerad)' : ''}${d.inApp ? ' i inbyggd webbläsare' : ''}${d.ref === 'invite' ? ' via inbjudningslänk' : d.ref === 'card' ? ' via ett delat resultatkort' : d.ref === 'daily' ? ' via ett delat dagsresultat' : d.ref === 'push' ? ' från en notis' : ''}`,
  },
  invite: { icon: '💌', text: (d) => (d.method === 'qr' ? 'Visade QR-koden' : d.method === 'shared' ? 'Delade inbjudningslänken' : d.method === 'copied' ? 'Kopierade inbjudningslänken' : 'Avbröt inbjudan') },
  share_result: { icon: '🖼️', text: (d) => (d.method === 'share' ? 'Delade resultatkortet' : 'Sparade resultatkortet') },
  view: { icon: '➡️', text: (d) => `${label(String(d.view))}` },
  room_created: { icon: '🏠', text: () => 'Skapade ett rum' },
  room_joined: { icon: '🚪', text: (d) => `Gick med i ett rum${d.via === 'link' ? ' via länk' : ''}` },
  resumed: { icon: '↩️', text: () => 'Gick tillbaka till ett spel' },
  join_failed: { icon: '⚠️', text: (d) => `Kom inte in: ${label(String(d.key))}`, warn: true },
  game_started: {
    icon: '▶️',
    text: (d) => `Startade match · ${d.players} spelare · ${d.total} låtar · ${label(String(d.list))}${d.teamMode && d.teamMode !== 'off' ? ` · ${label(String(d.teamMode))}` : ''}`,
  },
  game_finished: { icon: '🏁', text: (d) => `Match klar · ${d.rounds}/${d.total} låtar${d.durationSec ? ` · ${Math.round(Number(d.durationSec) / 60)} min` : ''}` },
  left: { icon: '🚶', text: (d) => `Lämnade (${label(String(d.phase))}${d.round ? `, låt ${d.round}/${d.total}` : ''})` },
  error: { icon: '❌', text: (d) => `Fel: ${label(String(d.key))}`, warn: true },
  audio_blocked: { icon: '🔇', text: () => 'Ljudet blockerades', warn: true },
  reconnect: { icon: '🔄', text: () => 'Återansluter' },
  outdated: { icon: '⏳', text: (d) => `Gammal version (värden har ${d.hostV})`, warn: true },
  token: { icon: '🪙', text: (d) => `Använde token: ${label(String(d.kind))}` },
  install: { icon: '⬇️', text: (d) => `Installation: ${label(String(d.kind))}` },
  local_started: { icon: '▶️', text: (d) => `Startade på en mobil · ${d.players} spelare` },
  local_finished: { icon: '🏁', text: () => 'Klar på en mobil' },
  tilt: { icon: '📐', text: (d) => (d.on ? 'Slog på lutning' : 'Stängde av lutning') },
  timeline_drag: { icon: '👆', text: () => 'Drog i tidslinjen' },
  avatar_set: { icon: '🙂', text: (d) => `Valde avatar ${d.avatar ?? ''}` },
  renamed: { icon: '✏️', text: () => 'Bytte alias' },
  profile: { icon: '👤', text: (d) => `${label(String(d.action))}${d.ok === false ? ` – misslyckades (${d.error})` : ''}`, warn: false },
  profile_tab: { icon: '🗂️', text: (d) => `Profil: ${({ history: 'Historik', stats: 'Statistik', board: 'Topplista', friends: 'Vänner' } as Record<string, string>)[String(d.tab)] ?? d.tab}` },
  board: { icon: '🏆', text: (d) => `Topplistan (${d.scope === 'friends' ? 'vänner' : 'veckan'})` },
  login_start: { icon: '🔑', text: (d) => `Började logga in (${d.method})` },
  login: { icon: '✅', text: (d) => `Loggade in med ${d.method}${d.linked ? ' (gästhistoriken följde med)' : ''}` },
  otp_sent: { icon: '✉️', text: (d) => (d.type === 'new_email' ? 'Fick kod (ny e-post)' : 'Fick kod (befintligt konto)') },
  otp_failed: { icon: '⚠️', text: (d) => `${d.step === 'verify' ? 'Fel kod' : 'Kod kunde inte skickas'}: ${d.error}`, warn: true },
  keep_playing: { icon: '🎮', text: () => 'Spelade vidare innan koden' },
  logout: { icon: '👋', text: () => 'Loggade ut' },
  daily_started: { icon: '🗓️', text: (d) => `Började Dagens 5 låtar #${d.day}` },
  daily_finished: { icon: '🏁', text: (d) => `Dagens 5 låtar #${d.day}: ${d.score} p ${String(d.grid ?? '').replace(/./g, (c) => ({ '0': '🎯', '1': '🟩', '2': '🟨', '3': '🟧', '4': '🟥' } as Record<string, string>)[c] ?? '⬛')}${Number(d.streak) > 1 ? ` · 🔥 ${d.streak}` : ''}` },
  daily_share: { icon: '📣', text: (d) => (d.method === 'shared' ? 'Delade dagens resultat' : d.method === 'copied' ? 'Kopierade dagens resultat' : 'Avbröt delning') },
  daily_saved: { icon: '⚠️', text: (d) => `Dagens resultat sparades inte: ${d.error}`, warn: true },
  push: { icon: '🔔', text: (d) => ({ on: 'Slog på notiser', off: 'Stängde av notiser', denied: 'Nekade notiser', error: `Notiser gick inte att slå på: ${d.error}` } as Record<string, string>)[String(d.action)] ?? 'Notiser', },
  push_open: { icon: '📲', text: () => 'Öppnade appen från en notis' },
  match_saved: {
    icon: '💾',
    text: (d) => (d.ok ? `Matchen sparades${d.host ? ' (värd)' : ''}` : `Matchen sparades INTE${d.host ? ' (värd)' : ''}: ${d.error}`),
  },
}
const describe = (e: Ev) => EVENT[e.type]?.text(e.data) ?? `${e.type} ${short(e.data)}`
const iconOf = (e: Ev) => EVENT[e.type]?.icon ?? '•'
const isWarn = (e: Ev) => !!EVENT[e.type]?.warn || (['profile', 'match_saved'].includes(e.type) && e.data.ok === false)
const short = (d: Record<string, unknown>) =>
  Object.entries(d).filter(([k]) => k !== 'os').map(([k, v]) => `${k}: ${v}`).join(' · ')

// ---------- Live ----------
const s = computed(() => data.value?.stats)
const c = (k: string) => s.value?.counts[k] ?? 0
const live = computed(() => data.value?.live ?? [])
const online = computed(() => data.value?.online ?? [])
const inRoom = (room: string) => online.value.filter((d) => d.room === room)
const onlineCountries = computed(() => {
  const m = new Map<string, number>()
  for (const d of online.value) m.set(d.country ?? '?', (m.get(d.country ?? '?') ?? 0) + 1)
  return [...m].sort((a, b) => b[1] - a[1])
})
const liveNow = computed(() => ({
  online: online.value.length,
  rooms: live.value.length,
  playing: live.value.filter((r) => r.phase && !['lobby', 'final'].includes(r.phase)).reduce((n, r) => n + (r.online ?? 0), 0),
  countries: onlineCountries.value.filter(([cc]) => cc !== '?').length,
}))
const where = (d: Device) => {
  if (d.room) return `${d.view === 'host' ? 'Värd i rum' : 'I rum'} ${d.room}`
  return label(d.view ?? 'home')
}
const roomPhase = (r: LiveRoom) =>
  r.phase === 'lobby' ? 'I lobbyn' : r.phase === 'final' ? 'Slutresultat' : `Låt ${r.round ?? 0} av ${r.total ?? '–'}`

// ---------- Spelare ----------
const search = ref('')
const people = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = data.value?.people ?? []
  if (!q) return list
  return list.filter((d) =>
    [d.name, d.city, d.country, countryName(d.country), d.device, d.room].some((v) => v && String(v).toLowerCase().includes(q)),
  )
})
const peopleSummary = computed(() => {
  const list = data.value?.people ?? []
  return {
    total: list.length,
    registered: list.filter((d) => d.registered).length,
    app: list.filter((d) => d.standalone).length,
    returning: list.filter((d) => d.sessions > 1).length,
  }
})

// ---------- Statistik ----------
const leftEarly = computed(() => {
  const d = s.value?.dist.leftPhase ?? {}
  return Object.entries(d).filter(([k]) => !['lobby', 'final'].includes(k)).reduce((n, [, v]) => n + v, 0)
})
const problems = computed(() => c('join_failed') + c('error') + c('audio_blocked'))
const kpis = computed(() => [
  { label: 'Unika telefoner', value: s.value?.devices ?? 0, sub: `${data.value?.newDevices ?? 0} nya` },
  { label: 'Matcher startade', value: c('game_started'), sub: `+ ${c('local_started')} på en mobil` },
  { label: 'Spelade klart', value: pct(c('game_finished'), c('game_started')), sub: `${c('game_finished')} av ${c('game_started')}` },
  { label: 'Lämnade mitt i', value: leftEarly.value, sub: `${c('left')} lämnade totalt` },
  { label: 'Snitt spelare / match', value: s.value?.games.avgPlayers ?? '–' },
  { label: 'Snitt låtar / match', value: s.value?.games.avgSongs ?? '–' },
  { label: 'Snittlängd', value: s.value?.games.avgMinutes != null ? `${s.value.games.avgMinutes} min` : '–' },
  { label: 'Problem', value: problems.value, sub: `${c('reconnect')} återanslutningar`, warn: problems.value > 0 },
])
const funnel = computed(() => {
  const f = s.value?.funnel
  if (!f) return []
  const steps = [
    { label: 'Öppnade appen', n: f.opened },
    { label: 'Gick in i ett rum', n: f.entered },
    { label: 'Startade en match (värd)', n: f.hosted },
    { label: 'Loggade in', n: f.logged_in },
  ]
  const max = Math.max(1, f.opened)
  return steps.map((st) => ({ ...st, w: (100 * st.n) / max, share: pct(st.n, f.opened) }))
})
const bars = (key: string) => {
  const d = s.value?.dist[key] ?? {}
  const rows = Object.entries(d).sort((a, b) => b[1] - a[1])
  const max = Math.max(1, ...rows.map(([, n]) => n))
  const sum = rows.reduce((n, [, v]) => n + v, 0)
  const name = key === 'country' ? (k: string) => `${flag(k)} ${countryName(k)}` : label
  return rows.map(([k, n]) => ({ k, label: name(k), n, w: (100 * n) / max, share: pct(n, sum) }))
}
const PANELS = [
  { key: 'country', title: 'Länder', note: 'unika telefoner' },
  { key: 'ref', title: 'Kom via', note: 'unika telefoner' },
  { key: 'invite', title: 'Inbjudningar & delningar', note: 'händelser' },
  { key: 'joinVia', title: 'Gick med via', note: 'rum' },
  { key: 'os', title: 'Enheter', note: 'unika telefoner' },
  { key: 'app', title: 'App eller webbläsare', note: 'unika telefoner' },
  { key: 'view', title: 'Skärmar', note: 'besök' },
  { key: 'list', title: 'Låtlistor', note: 'matcher' },
  { key: 'teamMode', title: 'Lagläge', note: 'matcher' },
  { key: 'token', title: 'Tokens', note: 'användningar' },
  { key: 'login', title: 'Inloggning', note: 'händelser' },
  { key: 'profile', title: 'Profiländringar', note: 'händelser' },
  { key: 'error', title: 'Problem per typ', note: 'händelser' },
  { key: 'errorOs', title: 'Problem per enhet', note: 'händelser' },
  { key: 'leftPhase', title: 'När spelare lämnade', note: 'tryckte Lämna' },
  { key: 'lang', title: 'Språk', note: 'unika telefoner' },
  { key: 'version', title: 'Appversioner', note: 'unika telefoner' },
  { key: 'install', title: 'Installationsrutan', note: 'händelser' },
]
const perDay = computed(() => {
  const rows = s.value?.perDay ?? []
  const max = Math.max(1, ...rows.map((r) => r.games))
  return rows.map((r) => ({ ...r, h: (100 * r.games) / max }))
})
const hover = ref<number | null>(null)

// ---------- Händelser ----------
const typeFilter = ref('')
const eventTypes = computed(() => [...new Set((s.value?.recent ?? []).map((e) => e.type))].sort())
const feed = computed(() => (s.value?.recent ?? []).filter((e) => !typeFilter.value || e.type === typeFilter.value))
</script>

<template>
  <main class="admin">
    <!-- Inloggning -->
    <form v-if="!token" class="login card stack" @submit.prevent="login">
      <input v-model="input" type="password" placeholder="Lösenord" autocomplete="current-password" />
      <button class="btn" :disabled="!input.trim()">Logga in</button>
      <p v-if="error" class="error">{{ error }}</p>
    </form>

    <template v-else>
      <header class="top">
        <div>
          <h1>Panoram · Admin</h1>
          <p class="muted small">Uppdateras var 15:e sekund<span v-if="data"> · senast {{ time(data.now) }}</span><span v-if="loading"> · hämtar…</span></p>
        </div>
        <div class="range">
          <button v-for="d in [1, 7, 30]" :key="d" class="chip" :class="{ on: days === d }" @click="setDays(d)">
            {{ d === 1 ? '24 h' : `${d} dagar` }}
          </button>
          <button class="chip" @click="logout">Logga ut</button>
        </div>
      </header>
      <nav class="tabs" role="tablist">
        <button v-for="tb in TABS" :key="tb.id" role="tab" class="tab" :class="{ on: tab === tb.id }" :aria-selected="tab === tb.id" @click="setTab(tb.id)">
          {{ tb.label }}
          <span v-if="tb.id === 'live' && data" class="badge">{{ liveNow.online }}</span>
        </button>
      </nav>
      <p v-if="error" class="error">{{ error }}</p>

      <template v-if="data && s">
        <!-- ================= LIVE ================= -->
        <template v-if="tab === 'live'">
          <section class="tiles kpis">
            <div class="card tile"><span class="muted small"><span class="pulse" aria-hidden="true" /> Online nu</span><span class="num">{{ liveNow.online }}</span><span class="muted small">appen öppen</span></div>
            <div class="card tile"><span class="muted small">Aktiva rum</span><span class="num">{{ liveNow.rooms }}</span></div>
            <div class="card tile"><span class="muted small">Spelar en match</span><span class="num">{{ liveNow.playing }}</span></div>
            <div class="card tile"><span class="muted small">Länder</span><span class="num">{{ liveNow.countries }}</span>
              <span class="muted small flags">{{ onlineCountries.map(([cc]) => flag(cc)).join(' ') }}</span></div>
          </section>

          <section class="card">
            <h2>Spelar tillsammans <span class="muted small">· rum just nu</span></h2>
            <div v-if="live.length" class="rooms">
              <article v-for="r in live" :key="r.room" class="room">
                <header class="room-head">
                  <span class="mono code">{{ r.room }}</span>
                  <span class="pill" :class="{ hot: r.phase && !['lobby', 'final'].includes(r.phase) }">{{ roomPhase(r) }}</span>
                  <span class="muted small">{{ label(r.list ?? '') }}<template v-if="r.team_mode && r.team_mode !== 'off'"> · {{ label(r.team_mode) }}</template></span>
                  <span class="muted small push">{{ ago(r.updated_at) }} sedan</span>
                </header>
                <ul v-if="r.roster?.length" class="roster">
                  <li v-for="p in r.roster" :key="p.id" :class="{ off: !p.online }" :style="teamHex(p.team) ? { boxShadow: `inset 3px 0 0 ${teamHex(p.team)}` } : {}">
                    <span class="av">{{ p.avatar || '🙂' }}</span>
                    <span class="nm">{{ p.name || '?' }}</span>
                    <span v-if="p.total != null && r.phase !== 'lobby'" class="pts">{{ p.total }}</span>
                    <span class="dot" :title="p.online ? 'Online' : 'Inte ansluten'" />
                  </li>
                </ul>
                <p v-else class="muted small">{{ r.online ?? 0 }} av {{ r.players ?? 0 }} online (gammal appversion, inga namn)</p>
                <p v-if="inRoom(r.room).length" class="muted small from">
                  Från:
                  <button v-for="d in inRoom(r.room)" :key="d.device" class="linkish" @click="openPerson(d.device)">
                    {{ flag(d.country) }} {{ displayName(d) }}<template v-if="d.city"> ({{ d.city }})</template>
                  </button>
                </p>
              </article>
            </div>
            <p v-else class="muted small">Inga rum spelas just nu.</p>
          </section>

          <section class="card">
            <h2><span class="pulse" aria-hidden="true" /> Online nu <span class="muted small">· har appen öppen</span></h2>
            <div v-if="online.length" class="table-wrap">
              <table>
                <thead><tr><th>Spelare</th><th>Var</th><th>Varifrån</th><th>Enhet</th><th>Konto</th><th>Senast</th></tr></thead>
                <tbody>
                  <tr v-for="d in online" :key="d.device" class="click" @click="openPerson(d.device)">
                    <td><span class="av">{{ d.avatar || '🙂' }}</span> <strong>{{ displayName(d) }}</strong></td>
                    <td>{{ where(d) }}</td>
                    <td>{{ flag(d.country) }} {{ placeOf(d) }}</td>
                    <td>{{ label(d.os ?? '') }}{{ d.standalone ? ' · app' : '' }}</td>
                    <td><span v-if="d.registered" class="pill gold">Inloggad</span><span v-else class="muted">Gäst</span></td>
                    <td class="muted">{{ ago(d.last_seen) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="muted small">Ingen har appen öppen just nu.</p>
          </section>
        </template>

        <!-- ================= SPELARE ================= -->
        <template v-else-if="tab === 'people'">
          <section class="tiles kpis">
            <div class="card tile"><span class="muted small">Telefoner i perioden</span><span class="num">{{ peopleSummary.total }}</span><span class="muted small">{{ data.newDevices }} nya</span></div>
            <div class="card tile"><span class="muted small">Kom tillbaka</span><span class="num">{{ pct(peopleSummary.returning, peopleSummary.total) }}</span><span class="muted small">{{ peopleSummary.returning }} öppnat fler gånger</span></div>
            <div class="card tile"><span class="muted small">Inloggade</span><span class="num">{{ peopleSummary.registered }}</span><span class="muted small">{{ pct(peopleSummary.registered, peopleSummary.total) }}</span></div>
            <div class="card tile"><span class="muted small">Installerad app</span><span class="num">{{ peopleSummary.app }}</span><span class="muted small">{{ pct(peopleSummary.app, peopleSummary.total) }}</span></div>
          </section>
          <section class="card">
            <div class="head-row">
              <h2>Alla spelare <span class="muted small">· senast sedda först</span></h2>
              <input v-model="search" class="search" type="search" placeholder="Sök namn, stad, land…" />
            </div>
            <div class="table-wrap tall">
              <table>
                <thead><tr><th>Spelare</th><th>Varifrån</th><th>Enhet</th><th>Konto</th><th>Besök</th><th>Händelser</th><th>Första gången</th><th>Senast</th></tr></thead>
                <tbody>
                  <tr v-for="d in people" :key="d.device" class="click" @click="openPerson(d.device)">
                    <td><span class="av">{{ d.avatar || '🙂' }}</span> <strong>{{ displayName(d) }}</strong></td>
                    <td>{{ flag(d.country) }} {{ placeOf(d) }}</td>
                    <td>{{ label(d.os ?? '') }}{{ d.standalone ? ' · app' : '' }}</td>
                    <td><span v-if="d.registered" class="pill gold">Inloggad</span><span v-else class="muted">Gäst</span></td>
                    <td class="mono">{{ d.sessions }}</td>
                    <td class="mono">{{ d.events }}</td>
                    <td class="muted nowrap">{{ time(d.first_seen) }}</td>
                    <td class="muted nowrap">{{ ago(d.last_seen) }} sedan</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-if="!people.length" class="muted small">Ingen ännu.</p>
          </section>
        </template>

        <!-- ================= MATCHER ================= -->
        <template v-else-if="tab === 'matches'">
          <section class="card">
            <h2>Spelade matcher <span class="muted small">· vilka spelade tillsammans</span></h2>
            <div v-if="data.matches.length" class="matches">
              <article v-for="m in data.matches" :key="m.id" class="match">
                <header class="room-head">
                  <span class="muted small nowrap">{{ time(m.finished_at) }}</span>
                  <span class="mono code">{{ m.room }}</span>
                  <span class="muted small">{{ label(m.list ?? '') }} · {{ m.songs }} låtar · {{ m.players }} spelare</span>
                </header>
                <ol class="result">
                  <li v-for="(r, i) in m.rows" :key="i" :style="teamHex(r.team) ? { boxShadow: `inset 3px 0 0 ${teamHex(r.team)}` } : {}">
                    <span class="place">{{ r.place ?? '–' }}</span>
                    <span class="av">{{ r.avatar || '🙂' }}</span>
                    <button v-if="r.device" class="linkish nm" @click="openPerson(r.device)">{{ r.name }}</button>
                    <span v-else class="nm">{{ r.name }}</span>
                    <span v-if="r.registered" class="pill gold">@{{ r.code }}</span>
                    <span class="muted small loc">{{ r.country ? `${flag(r.country)} ${r.city ?? countryName(r.country)}` : '' }}</span>
                    <span class="pts">{{ r.total ?? '–' }}</span>
                  </li>
                </ol>
              </article>
            </div>
            <p v-else-if="data.matchesError || data.matchInfo?.error" class="error">Supabase: {{ data.matchesError || data.matchInfo?.error }}</p>
            <p v-else-if="data.matchInfo?.total" class="muted small">
              Inga matcher {{ days === 1 ? 'de senaste 24 timmarna' : `de senaste ${days} dagarna` }}.
              Totalt {{ data.matchInfo.total }} sparade, senast {{ time(data.matchInfo.last!) }} – välj en längre period ovan.
            </p>
            <p v-else class="muted small">
              Inga matcher sparade ännu. En match sparas när den spelats klart till slutresultatet (värden rapporterar allas poäng).
            </p>
          </section>
        </template>

        <!-- ================= STATISTIK ================= -->
        <template v-else-if="tab === 'stats'">
          <section class="tiles kpis">
            <div v-for="k in kpis" :key="k.label" class="card tile" :class="{ warn: k.warn }">
              <span class="muted small">{{ k.label }}</span>
              <span class="num">{{ k.value }}</span>
              <span v-if="k.sub" class="muted small">{{ k.sub }}</span>
            </div>
          </section>

          <section v-if="funnel.length" class="card">
            <h2>Hur långt folk kommer <span class="muted small">· unika telefoner</span></h2>
            <ul class="bars">
              <li v-for="f in funnel" :key="f.label" :title="`${f.label}: ${f.n} (${f.share})`">
                <span class="name">{{ f.label }}</span>
                <span class="track"><span class="fill" :style="{ width: f.w + '%' }" /></span>
                <span class="val">{{ f.n }} <span class="muted small">{{ f.share }}</span></span>
              </li>
            </ul>
          </section>

          <section v-if="perDay.length > 1" class="card">
            <h2>Matcher per dag</h2>
            <div class="days" @mouseleave="hover = null">
              <div v-for="(d, i) in perDay" :key="d.day" class="day" @mouseenter="hover = i" @focus="hover = i" tabindex="0">
                <div class="col"><div class="bar" :style="{ height: d.h + '%' }" /></div>
                <span class="muted tiny">{{ d.day.slice(5) }}</span>
                <div v-if="hover === i" class="tip" role="tooltip">
                  <strong>{{ d.day }}</strong>
                  <span>{{ d.games }} matcher · {{ d.finished }} klara</span>
                  <span>{{ d.devices }} telefoner · {{ d.problems }} problem</span>
                </div>
              </div>
            </div>
          </section>

          <section class="grid">
            <div v-for="p in PANELS" :key="p.key" class="card">
              <h2>{{ p.title }} <span class="muted small">· {{ p.note }}</span></h2>
              <ul v-if="bars(p.key).length" class="bars">
                <li v-for="b in bars(p.key)" :key="b.k" :title="`${b.label}: ${b.n} (${b.share})`">
                  <span class="name">{{ b.label }}</span>
                  <span class="track"><span class="fill" :style="{ width: b.w + '%' }" /></span>
                  <span class="val">{{ b.n }}</span>
                </li>
              </ul>
              <p v-else class="muted small">Inget ännu.</p>
            </div>
          </section>
        </template>

        <!-- ================= HÄNDELSER ================= -->
        <template v-else>
          <section class="card">
            <div class="head-row">
              <h2>Senaste händelser <span class="muted small">· {{ feed.length }} st</span></h2>
              <select v-model="typeFilter" class="search">
                <option value="">Alla typer</option>
                <option v-for="tp in eventTypes" :key="tp" :value="tp">{{ tp }}</option>
              </select>
            </div>
            <div class="table-wrap tall">
              <table>
                <thead><tr><th>Tid</th><th>Vem</th><th>Händelse</th><th>Rum</th><th>Enhet</th></tr></thead>
                <tbody>
                  <tr v-for="(e, i) in feed" :key="i" :class="{ click: !!e.device }" @click="openPerson(e.device ?? null)">
                    <td class="muted nowrap">{{ time(e.at) }}</td>
                    <td class="nowrap">{{ flag(e.country) }} {{ e.name || '–' }}</td>
                    <td :class="{ warn: isWarn(e) }">{{ iconOf(e) }} {{ describe(e) }}</td>
                    <td class="mono">{{ e.room ?? '' }}</td>
                    <td class="muted">{{ label(String(e.data.os ?? '')) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </template>
      </template>
    </template>

    <!-- ================= EN PERSON ================= -->
    <div v-if="person" class="drawer-bg" @click.self="closePerson">
      <aside class="drawer" role="dialog" aria-modal="true" aria-label="Spelare">
        <button class="close" aria-label="Stäng" @click="closePerson">✕</button>
        <p v-if="person.error" class="error">{{ person.error }}</p>
        <p v-else-if="!person.data" class="muted">Hämtar…</p>
        <template v-else>
          <header v-if="person.data.device" class="who">
            <span class="big-av">{{ person.data.device.avatar || '🙂' }}</span>
            <div>
              <h2 class="who-name">{{ displayName(person.data.device) }}
                <span v-if="person.data.device.registered" class="pill gold">Inloggad</span><span v-else class="pill">Gäst</span>
              </h2>
              <p class="muted small">{{ flag(person.data.device.country) }} {{ [person.data.device.city, person.data.device.region, countryName(person.data.device.country)].filter(Boolean).join(', ') }}</p>
            </div>
          </header>
          <dl v-if="person.data.device" class="facts">
            <div><dt>Just nu</dt><dd>{{ person.data.device.active && Date.now() - Date.parse(person.data.device.last_seen) < 100000 ? `Online · ${where(person.data.device)}` : `Sedd för ${ago(person.data.device.last_seen)} sedan` }}</dd></div>
            <div><dt>Enhet</dt><dd>{{ label(person.data.device.os ?? '') }} · {{ person.data.device.standalone ? 'installerad app' : 'webbläsare' }}</dd></div>
            <div><dt>Språk · version</dt><dd>{{ label(person.data.device.lang ?? '') }} · {{ person.data.device.v }}</dd></div>
            <div><dt>Besök</dt><dd>{{ person.data.device.sessions }} gånger · {{ person.data.device.events }} händelser</dd></div>
            <div><dt>Första gången</dt><dd>{{ time(person.data.device.first_seen) }}</dd></div>
            <div><dt>Telefon-id</dt><dd class="mono">{{ person.data.device.device }}</dd></div>
          </dl>

          <h3>Matcher <span class="muted small">· {{ person.data.matches.length }}</span></h3>
          <ul v-if="person.data.matches.length" class="mini-matches">
            <li v-for="m in person.data.matches" :key="m.id">
              <span class="muted small nowrap">{{ time(m.finished_at) }} · {{ label(m.list ?? '') }}</span>
              <span class="mates">
                <span v-for="(r, i) in m.rows" :key="i" class="mate" :class="{ me: r.device === person.id }">
                  {{ r.place }}. {{ r.avatar || '🙂' }} {{ r.name }} <b>{{ r.total }}</b>
                </span>
              </span>
            </li>
          </ul>
          <p v-else class="muted small">Inga sparade matcher.</p>

          <h3>Tidslinje</h3>
          <div v-for="g in personDays" :key="g.day" class="tl-day">
            <h4>{{ g.day }}</h4>
            <ul class="timeline">
              <li v-for="(e, i) in g.events" :key="i" :class="{ warn: isWarn(e) }">
                <span class="muted mono">{{ clock(e.at) }}</span>
                <span>{{ iconOf(e) }} {{ describe(e) }}<span v-if="e.room" class="muted"> · rum {{ e.room }}</span></span>
              </li>
            </ul>
          </div>
          <p v-if="!personDays.length" class="muted small">Inga händelser sparade.</p>
        </template>
      </aside>
    </div>
  </main>
</template>

<style scoped>
.admin { max-width: 1200px; margin: 0 auto; padding: 24px 16px 60px; display: flex; flex-direction: column; gap: 16px; }
h1 { font: 800 22px Unbounded, sans-serif; margin: 0; }
h2 { font: 800 15px Inter, sans-serif; margin: 0 0 12px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
h3 { font: 800 14px Inter, sans-serif; margin: 18px 0 8px; }
h4 { font: 700 12px Inter, sans-serif; margin: 12px 0 6px; color: var(--muted); text-transform: capitalize; }
.login { max-width: 360px; margin: 15vh auto 0; }
.login input { width: 100%; min-height: 48px; border-radius: 12px; border: 2px solid var(--line); background: var(--bg2); color: var(--ink); padding: 0 14px; font: 600 16px Inter; }
.top { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
.top p { margin: 4px 0 0; }
.range { display: flex; gap: 6px; flex-wrap: wrap; }
.range .chip { min-height: 36px; padding: 0 12px; font-size: 14px; }
.card { padding: 16px; }

.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line); overflow-x: auto; }
.tab {
  border: 0; background: transparent; color: var(--muted); font: 700 15px Inter, sans-serif; padding: 10px 14px;
  cursor: pointer; border-bottom: 3px solid transparent; margin-bottom: -1px; white-space: nowrap; display: flex; align-items: center; gap: 6px;
}
.tab.on { color: var(--ink); border-bottom-color: var(--gold); }
.badge { background: var(--mint); color: #15112b; border-radius: 999px; padding: 0 7px; font-size: 12px; line-height: 18px; }

.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
.kpis { grid-template-columns: repeat(4, 1fr); }
@media (max-width: 700px) { .kpis { grid-template-columns: repeat(2, 1fr); } }
.tile { display: flex; flex-direction: column; gap: 2px; }
.tile .muted.small { display: flex; align-items: center; gap: 6px; }
.flags { font-size: 16px; flex-wrap: wrap; }
.num { font: 800 28px Unbounded, sans-serif; color: var(--ink); font-variant-numeric: tabular-nums; }
.kpis .tile.warn .num { color: var(--pink); }
.pulse { width: 10px; height: 10px; border-radius: 50%; background: var(--mint); box-shadow: 0 0 0 0 rgba(94, 242, 194, .6); animation: pulse 1.6s infinite; flex: none; }
@keyframes pulse { 70% { box-shadow: 0 0 0 8px rgba(94, 242, 194, 0); } 100% { box-shadow: 0 0 0 0 rgba(94, 242, 194, 0); } }

.pill { display: inline-block; font-size: 12px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: rgba(255, 255, 255, .08); color: var(--ink); white-space: nowrap; }
.pill.gold { background: rgba(255, 181, 71, .16); color: var(--gold); }
.pill.hot { background: rgba(94, 242, 194, .16); color: var(--mint); }
.av { font-size: 18px; line-height: 1; }
.code { font-size: 15px; font-weight: 700; }
.push { margin-left: auto; }

/* Rum just nu */
.rooms, .matches { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
.room, .match { background: var(--bg2); border-radius: 14px; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
.room-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.roster, .result { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.roster li, .result li { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 8px; background: rgba(255, 255, 255, .04); }
.roster li.off { opacity: .5; }
.nm { font-weight: 700; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
.pts { font-variant-numeric: tabular-nums; font-weight: 800; margin-left: auto; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mint); flex: none; }
.off .dot { background: var(--muted); }
.result .nm { min-width: 5ch; flex: 1 1 auto; }
.result .pill { flex: none; }
@media (max-width: 520px) { .result .loc { display: none; } }
.place { width: 2ch; text-align: right; color: var(--muted); font-weight: 700; font-variant-numeric: tabular-nums; }
.from { margin: 0; display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: center; }
.linkish { border: 0; background: none; color: var(--ink); padding: 0; cursor: pointer; font: inherit; text-decoration: underline; text-decoration-color: var(--line); text-underline-offset: 3px; }
.linkish:hover { text-decoration-color: var(--gold); }

.head-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 4px; }
.head-row h2 { margin: 0; }
.search { min-height: 38px; border-radius: 10px; border: 1px solid var(--line); background: var(--bg2); color: var(--ink); padding: 0 12px; font: 500 14px Inter; min-width: 220px; }

.table-wrap { overflow-x: auto; margin-top: 12px; }
.table-wrap.tall { max-height: 640px; overflow-y: auto; }
.tall thead th { position: sticky; top: 0; background: var(--card); z-index: 1; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th { text-align: left; font-weight: 700; color: var(--muted); padding: 6px 10px; border-bottom: 1px solid var(--line); white-space: nowrap; }
td { padding: 7px 10px; border-bottom: 1px solid var(--line); vertical-align: middle; }
td.warn { color: var(--pink); font-weight: 700; }
tr.click { cursor: pointer; }
tr.click:hover td { background: rgba(255, 255, 255, .04); }
.mono { font-variant-numeric: tabular-nums; font-family: ui-monospace, Menlo, monospace; font-size: 13px; }
.nowrap { white-space: nowrap; }

.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }
.bars { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.bars li { display: grid; grid-template-columns: minmax(90px, 40%) 1fr auto; align-items: center; gap: 10px; font-size: 14px; }
.bars .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.track { height: 10px; border-radius: 4px; background: rgba(255, 255, 255, .06); overflow: hidden; }
.fill { display: block; height: 100%; border-radius: 0 4px 4px 0; background: var(--gold); }
.val { font-variant-numeric: tabular-nums; font-weight: 700; min-width: 2ch; text-align: right; white-space: nowrap; }

.days { display: flex; align-items: flex-end; gap: 4px; height: 160px; }
.day { flex: 1; position: relative; height: 100%; display: flex; flex-direction: column; align-items: center; gap: 4px; outline: none; }
.col { flex: 1; width: 100%; display: flex; align-items: flex-end; }
.bar { width: 100%; min-height: 2px; border-radius: 4px 4px 0 0; background: var(--gold); }
.day:hover .bar, .day:focus .bar { filter: brightness(1.15); }
.tiny { font-size: 11px; }
.tip {
  position: absolute; bottom: calc(100% - 20px); left: 50%; transform: translateX(-50%); z-index: 2;
  display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: 10px; white-space: nowrap;
  background: #0f0c20; border: 1px solid var(--line); font-size: 12px; pointer-events: none;
}

/* En person: panel från höger */
.drawer-bg { position: fixed; inset: 0; z-index: 30; background: rgba(8, 6, 20, .6); display: flex; justify-content: flex-end; }
.drawer {
  width: min(520px, 100%); height: 100%; overflow-y: auto; background: var(--card); padding: 20px 18px 40px;
  border-left: 1px solid var(--line); position: relative; box-shadow: -12px 0 40px rgba(0, 0, 0, .4);
}
.close { position: absolute; top: 12px; right: 12px; width: 36px; height: 36px; border-radius: 50%; border: 0; background: rgba(255, 255, 255, .08); color: var(--ink); cursor: pointer; font-size: 16px; }
.who { display: flex; gap: 14px; align-items: center; padding-right: 40px; }
.big-av { font-size: 40px; width: 64px; height: 64px; display: grid; place-items: center; background: var(--bg2); border-radius: 50%; flex: none; }
.who-name { font: 800 20px Inter, sans-serif; margin: 0; }
.who p { margin: 4px 0 0; }
.facts { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 16px; margin: 16px 0 0; }
.facts div { min-width: 0; }
.facts dt { color: var(--muted); font-size: 12px; }
.facts dd { margin: 2px 0 0; font-size: 14px; overflow-wrap: anywhere; }
.mini-matches { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
.mini-matches li { background: var(--bg2); border-radius: 10px; padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; }
.mates { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 13px; }
.mate.me { color: var(--gold); }
.timeline { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; }
.timeline li { display: grid; grid-template-columns: 68px 1fr; gap: 8px; padding: 5px 0; border-bottom: 1px solid var(--line); font-size: 14px; }
.timeline li.warn { color: var(--pink); }
</style>
