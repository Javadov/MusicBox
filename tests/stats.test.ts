import { describe, expect, it } from 'vitest'
import { addToStats, emptyStats } from '../src/lib/room'
import { achievements, summarize } from '../src/lib/stats'
import type { HistoryRow } from '../src/lib/account'

const row = (p: Partial<HistoryRow>): HistoryRow => ({
  id: 'x', at: '2026-11-30T12:00:00Z', list: 'international', songs: 10, players: 3, total: 500, place: 2,
  exact: 0, close: 0, guessed: 10, sumDiff: 50, bestStreak: 0, ...p,
})

describe('statistik under matchen', () => {
  it('räknar fullträffar, nära, snitt och svit', () => {
    let s = emptyStats()
    for (const d of [0, 2, 1, 5, null, 0, 1, 2]) s = addToStats(s, d)
    expect(s.guessed).toBe(7)
    expect(s.exact).toBe(2)
    expect(s.close).toBe(6)
    expect(s.sumDiff).toBe(11)
    expect(s.bestStreak).toBe(3)
    expect(s.streak).toBe(3)
  })
})

describe('profilstatistik och utmärkelser', () => {
  it('sammanfattar historiken', () => {
    const rows = [row({ place: 1, total: 1100, exact: 3, bestStreak: 6 }), row({ place: 2, total: 300 }), row({ players: 1, place: 1, total: 200 })]
    const s = summarize(rows)
    expect(s.games).toBe(3)
    expect(s.wins).toBe(1) // solomatchen räknas inte som vinst
    expect(s.winRate).toBe(0.5)
    expect(s.avgPoints).toBe(533)
    expect(s.bestScore).toBe(1100)
    expect(s.avgDiff).toBe(5)
    const a = Object.fromEntries(achievements(rows).map((x) => [x.id, x]))
    expect(a.first_game.done && a.first_win.done && a.bullseye.done && a.streak5.done && a.score1000.done && a.hat_trick.done).toBe(true)
    expect(a.games10.done).toBe(false)
    expect(a.games10.progress).toBeCloseTo(0.3)
  })
  it('tom historik', () => {
    expect(summarize([]).avgDiff).toBeNull()
    expect(achievements([]).every((x) => !x.done)).toBe(true)
  })
})
