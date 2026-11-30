import { beforeEach, describe, expect, it, vi } from 'vitest'

const mem = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: () => null, length: 0,
} as Storage

vi.mock('../src/lib/auth', () => ({ accessToken: vi.fn(async () => 'tok') }))
import { reportMatch } from '../src/lib/account'
import type { RoomState } from '../src/lib/room'

const state = (): RoomState => ({
  phase: 'final', round: 10, total: 10, roundId: 'r', audioAll: true, guessSeconds: 20, list: 'svenska',
  matchId: '1234-1764500000000',
  players: [{ id: 'a', name: 'Ali' }, { id: 'b', name: 'Bea' }],
  totals: { a: 700, b: 900 },
  stats: {
    a: { guessed: 10, exact: 2, close: 6, sumDiff: 25, streak: 1, bestStreak: 4 },
    b: { guessed: 9, exact: 3, close: 7, sumDiff: 18, streak: 0, bestStreak: 5 },
  },
})

describe('spara matchen', () => {
  beforeEach(() => {
    localStorage.clear()
    globalThis.fetch = vi.fn(async () => new Response('{"ok":true}', { status: 200 })) as typeof fetch
  })
  it('värden skickar allas poäng och placering med sin token', async () => {
    await reportMatch(state(), { id: 'a', name: 'Ali' }, true, '1234')
    const [url, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(url).toBe('/api/match')
    expect(init.headers.authorization).toBe('Bearer tok')
    const body = JSON.parse(init.body)
    expect(body).toMatchObject({ id: '1234-1764500000000', pid: 'a', host: true, songs: 10, list: 'svenska' })
    expect(body.players).toEqual([
      expect.objectContaining({ pid: 'b', total: 900, place: 1, exact: 3, bestStreak: 5 }),
      expect.objectContaining({ pid: 'a', total: 700, place: 2, exact: 2 }),
    ])
  })
  it('gästen kopplar bara sin egen rad – och bara en gång per match', async () => {
    await reportMatch(state(), { id: 'b', name: 'Bea' }, false, '1234')
    await reportMatch(state(), { id: 'b', name: 'Bea' }, false, '1234')
    const calls = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls
    expect(calls).toHaveLength(1)
    expect(JSON.parse(calls[0][1].body).players).toBeUndefined()
  })
  it('åskådare (inte med i matchen) sparar inget', async () => {
    await reportMatch(state(), { id: 'z', name: 'Zed' }, false, '1234')
    expect(fetch).not.toHaveBeenCalled()
  })
})
