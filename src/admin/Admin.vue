<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

// ---------- Data från /api/admin ----------
interface LiveRoom {
  room: string; updated_at: string; phase: string | null; round: number | null; total: number | null
  players: number | null; online: number | null; list: string | null; lang: string | null; v: string | null
}
interface Stats {
  devices: number
  counts: Record<string, number>
  dist: Record<string, Record<string, number>>
  games: { avgPlayers: number | null; avgSongs: number | null; avgMinutes: number | null }
  perDay: { day: string; devices: number; games: number; finished: number; problems: number }[]
  recent: { at: string; type: string; room: string | null; data: Record<string, unknown> }[]
}
interface Payload { now: string; days: number; stats: Stats; live: LiveRoom[] }

const TOKEN_KEY = 'ag-admin'
const token = ref(localStorage.getItem(TOKEN_KEY) ?? '')
const input = ref('')
const days = ref(1)
const data = ref<Payload | null>(null)
const error = ref('')
const loading = ref(false)

async function load() {
  if (!token.value) return
  loading.value = true
  try {
    const res = await fetch(`/api/admin?days=${days.value}`, { headers: { 'x-admin-token': token.value } })
    const body = await res.json().catch(() => ({ error: `Servern svarade ${res.status}` }))
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY)
      token.value = ''
    }
    if (!res.ok) throw new Error(body.error ?? res.statusText)
    data.value = body
    error.value = ''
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

// ---------- Uträkningar ----------
const s = computed(() => data.value?.stats)
const c = (k: string) => s.value?.counts[k] ?? 0
const live = computed(() => data.value?.live ?? [])
const liveNow = computed(() => ({
  rooms: live.value.length,
  online: live.value.reduce((n, r) => n + (r.online ?? 0), 0),
  playing: live.value.filter((r) => r.phase && !['lobby', 'final'].includes(r.phase)).length,
  lobby: live.value.filter((r) => r.phase === 'lobby').length,
}))
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)} %` : '–')
const leftEarly = computed(() => {
  const d = s.value?.dist.leftPhase ?? {}
  return Object.entries(d).filter(([k]) => !['lobby', 'final'].includes(k)).reduce((n, [, v]) => n + v, 0)
})
const problems = computed(() => c('join_failed') + c('error') + c('audio_blocked'))

const kpis = computed(() => [
  { label: 'Unika telefoner', value: s.value?.devices ?? 0 },
  { label: 'Matcher startade', value: c('game_started'), sub: `+ ${c('local_started')} på en mobil` },
  { label: 'Spelade klart', value: pct(c('game_finished'), c('game_started')), sub: `${c('game_finished')} av ${c('game_started')}` },
  { label: 'Lämnade mitt i', value: leftEarly.value, sub: `${c('left')} lämnade totalt` },
  { label: 'Snitt spelare / match', value: s.value?.games.avgPlayers ?? '–' },
  { label: 'Snitt låtar / match', value: s.value?.games.avgSongs ?? '–' },
  { label: 'Snittlängd', value: s.value?.games.avgMinutes != null ? `${s.value.games.avgMinutes} min` : '–' },
  { label: 'Problem', value: problems.value, sub: `${c('reconnect')} återanslutningar`, warn: problems.value > 0 },
])

// Etiketter på svenska
const LABELS: Record<string, string> = {
  ios: 'iPhone/iPad', android: 'Android', desktop: 'Dator', app: 'Installerad app', browser: 'Webbläsare',
  sv: 'Svenska', en: 'Engelska', tr: 'Turkiska', az: 'Azerbajdzjanska',
  international: 'Internationell', english: 'Engelska', svenska: 'Svenska', turkce: 'Türkçe', azerbaycanca: 'Azərbaycanca',
  hint: 'Ledtråd', double: 'Dubbla poäng', undo: 'Ändra gissning', peek: 'Kika',
  'err.noRoom': 'Hittade inget rum', 'err.noContact': 'Ingen kontakt med servern', 'err.connect': 'Kunde inte ansluta',
  'err.noSupabase': 'Supabase saknas', 'err.list': 'Låtlistan laddades inte', 'err.clips': 'Inga ljudklipp',
  audio_blocked: 'Ljudet blockerat (tryck för att spela)', outdated: 'Gammal appversion',
  lobby: 'Lobby', loading: 'Laddar låt', listen: 'Under låten', reveal: 'Svaret visas', final: 'Slutresultat',
  ios_shown: 'iPhone: instruktion visad', button_shown: 'Android: knapp visad', inapp_shown: 'Inbyggd webbläsare',
  accepted: 'Installerade', declined: 'Avböjde', dismissed: 'Stängde rutan',
}
const label = (k: string) => LABELS[k] ?? k
const bars = (key: string) => {
  const d = s.value?.dist[key] ?? {}
  const rows = Object.entries(d).sort((a, b) => b[1] - a[1])
  const max = Math.max(1, ...rows.map(([, n]) => n))
  const sum = rows.reduce((n, [, v]) => n + v, 0)
  return rows.map(([k, n]) => ({ k, label: label(k), n, w: (100 * n) / max, share: pct(n, sum) }))
}
const PANELS = [
  { key: 'os', title: 'Enheter', note: 'unika telefoner' },
  { key: 'app', title: 'App eller webbläsare', note: 'unika telefoner' },
  { key: 'error', title: 'Problem per typ', note: 'händelser' },
  { key: 'errorOs', title: 'Problem per enhet', note: 'händelser' },
  { key: 'leftPhase', title: 'När spelare lämnade', note: 'tryckte Lämna' },
  { key: 'list', title: 'Låtlistor', note: 'matcher' },
  { key: 'lang', title: 'Språk', note: 'unika telefoner' },
  { key: 'token', title: 'Tokens', note: 'användningar' },
  { key: 'version', title: 'Appversioner', note: 'unika telefoner' },
  { key: 'install', title: 'Installationsrutan', note: 'händelser' },
]

// Per dag: en serie (matcher), detaljer i tooltip
const perDay = computed(() => {
  const rows = s.value?.perDay ?? []
  const max = Math.max(1, ...rows.map((r) => r.games))
  return rows.map((r) => ({ ...r, h: (100 * r.games) / max }))
})
const hover = ref<number | null>(null)

const ago = (iso: string) => {
  const sec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000))
  return sec < 60 ? `${sec} s` : sec < 3600 ? `${Math.round(sec / 60)} min` : `${Math.round(sec / 3600)} h`
}
const time = (iso: string) => new Date(iso).toLocaleString('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const short = (d: Record<string, unknown>) =>
  Object.entries(d).filter(([k]) => k !== 'os').map(([k, v]) => `${k}: ${v}`).join(' · ')
</script>

<template>
  <main class="admin">
    <!-- Inloggning -->
    <form v-if="!token" class="login card stack" @submit.prevent="login">
      <h1>Admin</h1>
      <p class="muted small">Lösenordet är miljövariabeln <code>ADMIN_TOKEN</code> i Vercel.</p>
      <input v-model="input" type="password" placeholder="Lösenord" autocomplete="current-password" />
      <button class="btn" :disabled="!input.trim()">Logga in</button>
      <p v-if="error" class="error">{{ error }}</p>
    </form>

    <template v-else>
      <header class="top">
        <div>
          <h1>Gissa året · Admin</h1>
          <p class="muted small">Uppdateras var 15:e sekund<span v-if="data"> · senast {{ time(data.now) }}</span><span v-if="loading"> · hämtar…</span></p>
        </div>
        <div class="range">
          <button v-for="d in [1, 7, 30]" :key="d" class="chip" :class="{ on: days === d }" @click="setDays(d)">
            {{ d === 1 ? '24 h' : `${d} dagar` }}
          </button>
          <button class="chip" @click="logout">Logga ut</button>
        </div>
      </header>
      <p v-if="error" class="error">{{ error }}</p>

      <template v-if="data && s">
        <!-- Live nu -->
        <section class="card live">
          <h2><span class="pulse" aria-hidden="true" /> Just nu</h2>
          <div class="tiles">
            <div class="tile"><span class="num">{{ liveNow.online }}</span><span class="muted small">spelare online</span></div>
            <div class="tile"><span class="num">{{ liveNow.rooms }}</span><span class="muted small">aktiva rum</span></div>
            <div class="tile"><span class="num">{{ liveNow.playing }}</span><span class="muted small">i match</span></div>
            <div class="tile"><span class="num">{{ liveNow.lobby }}</span><span class="muted small">i lobbyn</span></div>
          </div>
          <div v-if="live.length" class="table-wrap">
            <table>
              <thead><tr><th>Rum</th><th>Läge</th><th>Låt</th><th>Spelare</th><th>Online</th><th>Lista</th><th>Språk</th><th>Version</th><th>Senast</th></tr></thead>
              <tbody>
                <tr v-for="r in live" :key="r.room">
                  <td class="mono">{{ r.room }}</td>
                  <td>{{ label(r.phase ?? '') }}</td>
                  <td>{{ r.round ?? 0 }}/{{ r.total ?? '–' }}</td>
                  <td>{{ r.players ?? '–' }}</td>
                  <td :class="{ warn: (r.online ?? 0) < (r.players ?? 0) }">{{ r.online ?? '–' }}</td>
                  <td>{{ label(r.list ?? '') }}</td>
                  <td>{{ label(r.lang ?? '') }}</td>
                  <td class="mono">{{ r.v }}</td>
                  <td class="muted">{{ ago(r.updated_at) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="muted small">Inga rum spelas just nu.</p>
        </section>

        <!-- Nyckeltal för perioden -->
        <section class="tiles kpis">
          <div v-for="k in kpis" :key="k.label" class="card tile" :class="{ warn: k.warn }">
            <span class="muted small">{{ k.label }}</span>
            <span class="num">{{ k.value }}</span>
            <span v-if="k.sub" class="muted small">{{ k.sub }}</span>
          </div>
        </section>

        <!-- Matcher per dag -->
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

        <!-- Fördelningar -->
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

        <!-- Senaste händelser -->
        <section class="card">
          <h2>Senaste händelser</h2>
          <div class="table-wrap events">
            <table>
              <thead><tr><th>Tid</th><th>Händelse</th><th>Rum</th><th>Enhet</th><th>Detaljer</th></tr></thead>
              <tbody>
                <tr v-for="(e, i) in s.recent" :key="i">
                  <td class="muted nowrap">{{ time(e.at) }}</td>
                  <td :class="{ warn: ['join_failed', 'error', 'audio_blocked', 'outdated'].includes(e.type) }">{{ e.type }}</td>
                  <td class="mono">{{ e.room ?? '' }}</td>
                  <td>{{ label(String(e.data.os ?? '')) }}</td>
                  <td class="muted">{{ short(e.data) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>
    </template>
  </main>
</template>

<style scoped>
.admin { max-width: 1200px; margin: 0 auto; padding: 24px 16px 60px; display: flex; flex-direction: column; gap: 16px; }
h1 { font: 800 22px Unbounded, sans-serif; margin: 0; }
h2 { font: 800 15px Manrope, sans-serif; margin: 0 0 12px; display: flex; align-items: center; gap: 8px; }
.login { max-width: 360px; margin: 15vh auto 0; }
.login input { width: 100%; min-height: 48px; border-radius: 12px; border: 2px solid var(--line); background: var(--bg2); color: var(--ink); padding: 0 14px; font: 600 16px Manrope; }
.top { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
.top p { margin: 4px 0 0; }
.range { display: flex; gap: 6px; flex-wrap: wrap; }
.range .chip { min-height: 36px; padding: 0 12px; font-size: 14px; }
.card { padding: 16px; }

.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
.kpis { grid-template-columns: repeat(4, 1fr); }
@media (max-width: 700px) { .kpis { grid-template-columns: repeat(2, 1fr); } }
.tile { display: flex; flex-direction: column; gap: 2px; }
.live .tile { background: var(--bg2); border-radius: 14px; padding: 12px 14px; }
.num { font: 800 28px Unbounded, sans-serif; color: var(--ink); font-variant-numeric: tabular-nums; }
.kpis .tile.warn .num { color: var(--pink); }
.pulse { width: 10px; height: 10px; border-radius: 50%; background: var(--mint); box-shadow: 0 0 0 0 rgba(94, 242, 194, .6); animation: pulse 1.6s infinite; }
@keyframes pulse { 70% { box-shadow: 0 0 0 8px rgba(94, 242, 194, 0); } 100% { box-shadow: 0 0 0 0 rgba(94, 242, 194, 0); } }

.table-wrap { overflow-x: auto; margin-top: 12px; }
.table-wrap.events { max-height: 520px; overflow-y: auto; }
.events thead th { position: sticky; top: 0; background: var(--card); }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th { text-align: left; font-weight: 700; color: var(--muted); padding: 6px 10px; border-bottom: 1px solid var(--line); white-space: nowrap; }
td { padding: 7px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
td.warn { color: var(--pink); font-weight: 700; }
.mono { font-variant-numeric: tabular-nums; font-family: ui-monospace, Menlo, monospace; font-size: 13px; }
.nowrap { white-space: nowrap; }

.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }
.bars { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.bars li { display: grid; grid-template-columns: minmax(90px, 40%) 1fr auto; align-items: center; gap: 10px; font-size: 14px; }
.bars .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.track { height: 10px; border-radius: 4px; background: rgba(255, 255, 255, .06); overflow: hidden; }
.fill { display: block; height: 100%; border-radius: 0 4px 4px 0; background: var(--gold); }
.val { font-variant-numeric: tabular-nums; font-weight: 700; min-width: 2ch; text-align: right; }

.days { display: flex; align-items: flex-end; gap: 4px; height: 160px; }
.day { flex: 1; position: relative; height: 100%; display: flex; flex-direction: column; align-items: center; gap: 4px; outline: none; }
.col { flex: 1; width: 100%; display: flex; align-items: flex-end; }
.bar { width: 100%; min-height: 2px; border-radius: 4px 4px 0 0; background: var(--gold); }
.day:hover .bar, .day:focus .bar { filter: brightness(1.15); }
.tiny { font-size: 11px; }
.tip {
  position: absolute; bottom: calc(100% - 20px); left: 50%; transform: translateX(-50%); z-index: 2;
  display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: 10px; white-space: nowrap;
  background: #120a2a; border: 1px solid var(--line); font-size: 12px; pointer-events: none;
}
</style>
