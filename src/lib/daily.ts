// Dagens 5 låtar: samma fem låtar för alla varje dag (lottas fram ur datumet – ingen server behövs).
// Ett försök per låt, max 100 p per låt. Resultatet sparas i telefonen och (för topplistan) på servern.
import { drawSongs, points, yearDiff } from './game'
import { loadSongs, type Song } from './songs'
import { accessToken } from './auth'
import { track } from './analytics'

export const DAILY_SONGS = 5
export const DAILY_MAX = DAILY_SONGS * 100
export const DAILY_CLIP_SECONDS = 15
/** Dag 1 = 2 december 2026 */
const EPOCH = Date.UTC(2026, 11, 2)

/** Dagens nummer utifrån telefonens datum (byts vid midnatt där man är) */
export function dayNumber(d = new Date()): number {
  return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - EPOCH) / 864e5) + 1
}
/** Millisekunder till nästa midnatt (nya låtar) */
export function msToNext(d = new Date()): number {
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
  return next.getTime() - d.getTime()
}

/** Slump som blir likadan på alla telefoner för samma frö (mulberry32) */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const hash = (s: string) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/**
 * Dagens låtar (med reserver om ett ljudklipp inte går att spela).
 * Bara låtar med förinlästa klipp och säkert år – så blir det samma låtar och samma svar för alla.
 */
export function pickDaily(pool: Song[], day: number): Song[] {
  const ok = pool.filter((s) => s.p && !s.u).sort((a, b) => `${a.a}|${a.t}`.localeCompare(`${b.a}|${b.t}`))
  return drawSongs(ok, DAILY_SONGS, seeded(hash(`panoram-daily-${day}`)))
}
export async function dailySongs(day = dayNumber()): Promise<Song[]> {
  return pickDaily(await loadSongs('international'), day)
}

// ---------- Resultat per låt ----------
/** Kod per låt: 0 exakt, 1 ≤2 år, 2 ≤5 år, 3 ≤10 år, 4 mer, x ingen gissning */
export function gridCode(guess: number | null, year: number): string {
  const d = yearDiff(guess, year)
  if (d == null) return 'x'
  return d === 0 ? '0' : d <= 2 ? '1' : d <= 5 ? '2' : d <= 10 ? '3' : '4'
}
const EMOJI: Record<string, string> = { '0': '🎯', '1': '🟩', '2': '🟨', '3': '🟧', '4': '🟥', x: '⬛' }
export const gridEmoji = (grid: string) => [...grid].map((c) => EMOJI[c] ?? '⬛').join('')

// ---------- Sparat i telefonen ----------
export interface DailyState {
  day: number
  /** gissningarna hittills (null = hann inte) */
  guesses: (number | null)[]
  /** rätt år för de spelade låtarna */
  years: number[]
  /** låtarna som spelats (artist|titel) – samma ordning som gissningarna */
  keys: string[]
}
const STATE = 'ag-daily'
const LOG = 'ag-daily-log'

export function loadState(day = dayNumber()): DailyState {
  try {
    const s = JSON.parse(localStorage.getItem(STATE) ?? 'null') as DailyState | null
    if (s && s.day === day) return s
  } catch { /* */ }
  return { day, guesses: [], years: [], keys: [] }
}
export function saveState(s: DailyState) {
  try { localStorage.setItem(STATE, JSON.stringify(s)) } catch { /* */ }
}
export const scoreOf = (s: DailyState) => s.guesses.reduce<number>((n, g, i) => n + points(g, s.years[i]), 0)
export const gridOf = (s: DailyState) => s.guesses.map((g, i) => gridCode(g, s.years[i])).join('')
export const isDone = (s: DailyState) => s.guesses.length >= DAILY_SONGS

/** Spelade dagar: dag → poäng */
export function loadLog(): Record<number, number> {
  try { return JSON.parse(localStorage.getItem(LOG) ?? '{}') } catch { return {} }
}
export function logResult(day: number, score: number) {
  const log = loadLog()
  log[day] = score
  // behåll ungefär ett år
  const keep = Object.keys(log).map(Number).sort((a, b) => b - a).slice(0, 400)
  try { localStorage.setItem(LOG, JSON.stringify(Object.fromEntries(keep.map((d) => [d, log[d]])))) } catch { /* */ }
}
/** Dagar i rad som spelats, fram till i dag (eller i går om dagens inte spelats än) */
export function streak(log = loadLog(), today = dayNumber()): number {
  let d = log[today] != null ? today : today - 1
  let n = 0
  while (log[d] != null) {
    n++
    d--
  }
  return n
}

/** Texten som delas (som Wordle): nummer, poäng, rutor, svit och länk */
export function shareText(day: number, score: number, grid: string, days: number, url: string): string {
  return [`Panoram #${day} 🎵 ${score}/${DAILY_MAX}`, gridEmoji(grid), days > 1 ? `🔥 ${days}` : '', url].filter(Boolean).join('\n')
}

// ---------- Server: topplistan ----------
export interface DailyRow { user_id: string; name: string | null; avatar: string | null; score: number; grid: string; me?: boolean }
export interface DailyBoard { top: DailyRow[]; friends: DailyRow[]; me: (DailyRow & { place: number }) | null; count: number }

async function call<T>(init: RequestInit & { query?: string } = {}): Promise<T> {
  const token = await accessToken()
  if (!token) throw new Error('no_account')
  const res = await fetch(`/api/daily${init.query ?? ''}`, {
    ...init,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.error ?? `http_${res.status}`)
  return body as T
}

/** Skickar dagens resultat (första resultatet gäller). Misslyckas tyst. */
export async function submitDaily(s: DailyState, name: string | undefined, avatar: string | undefined) {
  try {
    await call({ method: 'POST', body: JSON.stringify({ day: s.day, score: scoreOf(s), grid: gridOf(s), name, avatar }) })
  } catch (e) {
    track('daily_saved', { ok: false, error: e instanceof Error ? e.message : String(e) })
  }
}
export const getDailyBoard = (day: number) => call<DailyBoard>({ query: `?day=${day}` })
