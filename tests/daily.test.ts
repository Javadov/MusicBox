import { beforeEach, describe, expect, it, vi } from 'vitest'

const mem = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: () => null, length: 0,
} as Storage
vi.mock('../src/lib/auth', () => ({ accessToken: vi.fn(async () => null) }))

import {
  dayNumber, gridCode, gridEmoji, isDone, loadState, logResult, pickDaily, saveState, scoreOf, gridOf, seeded, shareText, streak,
} from '../src/lib/daily'
import type { Song } from '../src/lib/songs'

const pool: Song[] = Array.from({ length: 400 }, (_, i) => ({ a: `Artist ${i % 150}`, t: `Song ${i}`, y: 1960 + (i % 66), p: `u${i}` }))

beforeEach(() => mem.clear())

describe('dagens nummer', () => {
  it('dag 1 är 2 december 2026 och byts vid lokal midnatt', () => {
    expect(dayNumber(new Date(2026, 11, 2, 0, 1))).toBe(1)
    expect(dayNumber(new Date(2026, 11, 2, 23, 59))).toBe(1)
    expect(dayNumber(new Date(2026, 11, 3, 0, 0))).toBe(2)
    expect(dayNumber(new Date(2027, 0, 1, 12))).toBe(31)
  })
})

describe('samma låtar för alla', () => {
  it('samma dag ger samma låtar, oavsett ordningen i listan', () => {
    const a = pickDaily(pool, 7).slice(0, 5).map((s) => s.t)
    const b = pickDaily([...pool].reverse(), 7).slice(0, 5).map((s) => s.t)
    expect(a).toEqual(b)
  })
  it('olika dagar ger olika låtar', () => {
    expect(pickDaily(pool, 1).slice(0, 5)).not.toEqual(pickDaily(pool, 2).slice(0, 5))
  })
  it('bara låtar med förinläst klipp och säkert år', () => {
    const mixed = [...pool.slice(0, 50), { a: 'X', t: 'Utan klipp', y: 1990 }, { a: 'Y', t: 'Osäker', y: 1990, p: 'x', u: true }] as Song[]
    const picked = pickDaily(mixed, 3)
    expect(picked.some((s) => s.t === 'Utan klipp' || s.t === 'Osäker')).toBe(false)
    expect(picked.length).toBeGreaterThanOrEqual(5)
  })
  it('slumpen är likadan för samma frö', () => {
    const r1 = seeded(42), r2 = seeded(42)
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()])
  })
})

describe('resultat', () => {
  it('rutor per låt', () => {
    expect([gridCode(1990, 1990), gridCode(1992, 1990), gridCode(1995, 1990), gridCode(2000, 1990), gridCode(2010, 1990), gridCode(null, 1990)].join('')).toBe('01234x')
    expect(gridEmoji('01234')).toBe('🎯🟩🟨🟧🟥')
  })
  it('poäng och klar efter fem låtar', () => {
    const s = { day: 1, guesses: [1990, 1992, null, 1985, 2000], years: [1990, 1990, 1990, 1990, 1990], keys: ['a', 'b', 'c', 'd', 'e'] }
    expect(scoreOf(s)).toBe(100 + 80 + 0 + 50 + 0)
    expect(gridOf(s)).toBe('01x23')
    expect(isDone(s)).toBe(true)
    expect(isDone({ ...s, guesses: s.guesses.slice(0, 4) })).toBe(false)
  })
  it('sparas per dag – en ny dag börjar tomt', () => {
    saveState({ day: 5, guesses: [1990], years: [1991], keys: ['k'] })
    expect(loadState(5).guesses).toEqual([1990])
    expect(loadState(6).guesses).toEqual([])
  })
  it('svit: dagar i rad fram till i dag eller i går', () => {
    logResult(8, 300); logResult(9, 200); logResult(10, 400)
    expect(streak(undefined, 10)).toBe(3)
    expect(streak(undefined, 11)).toBe(3) // dagens inte spelad än – sviten lever
    expect(streak(undefined, 12)).toBe(0)
  })
  it('delningstexten', () => {
    expect(shareText(12, 412, '01234', 3, 'https://x.app/?ref=daily')).toBe('Panoram #12 🎵 412/500\n🎯🟩🟨🟧🟥\n🔥 3\nhttps://x.app/?ref=daily')
    expect(shareText(1, 50, 'xxxx4', 1, 'u')).toBe('Panoram #1 🎵 50/500\n⬛⬛⬛⬛🟥\nu')
  })
})
