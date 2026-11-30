import type { Song } from './songs'
import type { MessageKey } from '../i18n'

/**
 * Poäng: mest poäng vinner.
 * - Träffsäkerhet: 100 p för exakt rätt år, 10 p mindre per år fel (0 p vid 10+ år fel).
 * - Snabbhetsbonus (online): upp till +50 p. Skalas med träffsäkerheten,
 *   så en snabb men vild gissning ger nästan ingen bonus.
 */
export const MAX_POINTS = 100
export const POINTS_PER_YEAR = 10
export const SPEED_BONUS = 50

export function yearDiff(guess: number | null | undefined, year: number): number | null {
  return guess == null ? null : Math.abs(Math.round(guess) - year)
}

export function accuracyPoints(guess: number | null | undefined, year: number): number {
  const d = yearDiff(guess, year)
  return d == null ? 0 : Math.max(0, MAX_POINTS - d * POINTS_PER_YEAR)
}

/** 1 = svarade direkt, 0 = svarade i sista stund. */
export function speedFactor(elapsedMs: number, windowMs: number): number {
  if (windowMs <= 0) return 0
  return 1 - Math.min(1, Math.max(0, elapsedMs / windowMs))
}

export function speedBonus(guess: number | null | undefined, year: number, speed?: number | null): number {
  if (speed == null) return 0
  return Math.round((SPEED_BONUS * accuracyPoints(guess, year) * Math.min(1, Math.max(0, speed))) / MAX_POINTS)
}

/** Totala poäng för en gissning. `speed` (0–1) utelämnas där snabbhet inte räknas. */
export function points(guess: number | null | undefined, year: number, speed?: number | null): number {
  return accuracyPoints(guess, year) + speedBonus(guess, year, speed)
}

export function shuffle<T>(arr: T[], rnd = Math.random): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Tokens per spelare: 1 per 5 låtar (10 låtar → 2, 25 → 5). */
export const tokensFor = (songs: number) => Math.floor(songs / 5)

/** Ledtråden: vilket decennium låten är från, t.ex. { from: 1980, to: 1989 }. */
export const decadeHint = (year: number) => {
  const from = Math.floor(year / 10) * 10
  return { from, to: from + 9 }
}

/** Huvudartist, så att "Röya & Miri Yusif" och "Röya" räknas som samma artist. */
export function artistKey(artist: string): string {
  return artist
    .toLowerCase()
    .split(/\s*(?:&|,|\/|\+| feat\.? | ft\.? | featuring | x | and | with | ve | və )\s*/)[0]
    .replace(/^the /, '')
    .trim()
}

/** Unik nyckel för en låt (för "nyligen spelade"). */
export const songKey = (s: Song) => `${s.a}|${s.t}`.toLowerCase()

const decade = (s: Song) => Math.floor(s.y / 10)

/**
 * Drar låtar till en match – blandat, men inte rakt av slumpmässigt:
 * 1. Bred spridning över decennier: ett decennium lottas fram för varje låt, viktat med
 *    roten ur hur många låtar det har. Små decennier kommer alltså med oftare än vid ren slump.
 * 2. Olika artister: samma artist väljs inte igen så länge det finns andra kvar.
 * 3. Nyligen spelade låtar (`recent`) väljs bara om det behövs.
 * 4. Ordningen sprids ut: aldrig samma artist två låtar i rad, och helst minst 5 år mellan
 *    två låtar i rad (samma decennium är tillåtet, så att ordningen inte går att förutse).
 * Extra låtar tas med som reserv om ett ljudklipp saknas.
 */
export function drawSongs(
  songs: Song[],
  count: number,
  rnd = Math.random,
  recent: ReadonlySet<string> = new Set(),
): Song[] {
  const n = Math.min(songs.length, count * 2 + 15)
  const shuffled = shuffle(songs, rnd)
  const fresh = shuffled.filter((s) => !recent.has(songKey(s)))
  const old = shuffled.filter((s) => recent.has(songKey(s)))

  const artistUses = new Map<string, number>()
  const uses = (s: Song) => artistUses.get(artistKey(s.a)) ?? 0
  const picked: Song[] = []

  // först bland låtar som inte spelats nyligen, sedan (bara om det behövs) bland resten
  for (const pool of [fresh, old]) {
    const buckets = new Map<number, Song[]>()
    for (const song of pool) {
      const d = decade(song)
      if (!buckets.has(d)) buckets.set(d, [])
      buckets.get(d)!.push(song)
    }
    while (picked.length < n) {
      const open = [...buckets].filter(([, list]) => list.length)
      if (!open.length) break
      // lotta ett decennium, viktat med roten ur antalet låtar kvar
      const weights = open.map(([, list]) => Math.sqrt(list.length))
      let r = rnd() * weights.reduce((a, b) => a + b, 0)
      let i = 0
      while (i < open.length - 1 && (r -= weights[i]) > 0) i++
      const list = open[i][1]
      // en låt av en artist som använts minst hittills
      const least = Math.min(...list.map(uses))
      const [song] = list.splice(list.findIndex((s) => uses(s) === least), 1)
      artistUses.set(artistKey(song.a), uses(song) + 1)
      picked.push(song)
    }
  }
  return spreadOut(picked, rnd)
}

/** Ordnar låtarna så att två i rad skiljer sig så mycket som möjligt. */
function spreadOut(songs: Song[], rnd: () => number): Song[] {
  const left = [...songs]
  const out: Song[] = []
  // sökordningen följer urvalet (färska först), med lite slump bland de närmaste
  while (left.length) {
    const prev = out[out.length - 1]
    const rules: ((s: Song) => boolean)[] = prev
      ? [
          // samma decennium får förekomma (1981 → 1988), annars kan man räkna ut nästa
          (s) => artistKey(s.a) !== artistKey(prev.a) && Math.abs(s.y - prev.y) >= 5,
          (s) => artistKey(s.a) !== artistKey(prev.a),
          () => true,
        ]
      : [() => true]
    for (const ok of rules) {
      const candidates = left.slice(0, 8).filter(ok)
      const pool = candidates.length ? candidates : left.filter(ok)
      if (!pool.length) continue
      const pick = pool[Math.floor(rnd() * Math.min(pool.length, 3))]
      left.splice(left.indexOf(pick), 1)
      out.push(pick)
      break
    }
  }
  return out
}

export interface Ranked {
  id: string
  name: string
  total: number
  place: number
}

/** Sorterar fallande (flest poäng först). Lika poäng delar placering. */
export function rank<P extends { id: string; name: string }>(players: P[], totals: Record<string, number>): (P & Ranked)[] {
  const sorted = players
    .map((p) => ({ ...p, total: totals[p.id] ?? 0 }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'sv'))
  let place = 0
  let prev = -1
  return sorted.map((p, i) => {
    if (p.total !== prev) {
      place = i + 1
      prev = p.total
    }
    return { ...p, place }
  })
}

/** Bedömning av en gissning, som översättningsnyckel (visa med t()). */
export function verdict(diff: number | null): MessageKey {
  if (diff == null) return 'verdict.missed'
  if (diff === 0) return 'verdict.exact'
  if (diff <= 2) return 'verdict.superClose'
  if (diff <= 5) return 'verdict.close'
  if (diff < 10) return 'verdict.ok' // 10+ år fel ger 0 p
  return 'verdict.far'
}

// ---------- Lagläge ----------
export type TeamMode = 'off' | 'pairs' | 'two'
export const TEAM_COLORS = ['blue', 'red', 'green', 'yellow', 'purple', 'orange', 'pink', 'teal'] as const
export type TeamColor = (typeof TEAM_COLORS)[number]
export interface Team { id: TeamColor; members: string[] }

/** Minsta antal spelare för lagläget */
export const minPlayersFor = (mode: TeamMode) => (mode === 'pairs' ? 4 : mode === 'two' ? 2 : 0)

/**
 * Lottar lag. "Två och två": lag om två (vid udda antal blir ett lag tre), högst 8 lag.
 * "2 lag": två lika stora lag.
 */
export function makeTeams(ids: string[], mode: TeamMode, rnd = Math.random): Team[] | undefined {
  if (mode === 'off' || ids.length < minPlayersFor(mode)) return undefined
  const count = mode === 'two' ? 2 : Math.min(TEAM_COLORS.length, Math.floor(ids.length / 2))
  const teams: Team[] = Array.from({ length: count }, (_, i) => ({ id: TEAM_COLORS[i], members: [] }))
  shuffle(ids, rnd).forEach((id, i) => teams[i % count].members.push(id))
  return teams
}

export interface RankedTeam extends Team { total: number; place: number }

/** Lagets poäng = snittet av medlemmarnas poäng (rättvist även när ett lag har tre). */
export function rankTeams(teams: Team[], totals: Record<string, number>): RankedTeam[] {
  const scored = teams.map((t) => ({
    ...t,
    total: t.members.length ? Math.round(t.members.reduce((n, id) => n + (totals[id] ?? 0), 0) / t.members.length) : 0,
  }))
  scored.sort((a, b) => b.total - a.total)
  let place = 0
  let prev = -1
  return scored.map((t, i) => {
    if (t.total !== prev) {
      place = i + 1
      prev = t.total
    }
    return { ...t, place }
  })
}
export const teamOf = (teams: Team[] | undefined, id: string) => teams?.find((t) => t.members.includes(id))
