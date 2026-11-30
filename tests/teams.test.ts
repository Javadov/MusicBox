import { describe, expect, it } from 'vitest'
import { makeTeams, rankTeams, teamOf } from '../src/lib/game'
import { AVATARS, avatarOf, defaultAvatar } from '../src/lib/avatar'

const ids = (n: number) => Array.from({ length: n }, (_, i) => 'p' + i)

describe('lagläge', () => {
  it('två och två: lag om två, udda antal ger ett lag om tre', () => {
    for (const n of [4, 5, 6, 7, 10]) {
      const teams = makeTeams(ids(n), 'pairs')!
      expect(teams.length).toBe(Math.floor(n / 2))
      const sizes = teams.map((t) => t.members.length).sort()
      expect(sizes.every((s) => s === 2 || s === 3)).toBe(true)
      expect(sizes.filter((s) => s === 3).length).toBe(n % 2)
      expect(new Set(teams.flatMap((t) => t.members)).size).toBe(n) // alla med, ingen dubbelt
    }
  })
  it('2 lag: två lika stora lag (±1)', () => {
    const teams = makeTeams(ids(7), 'two')!
    expect(teams.map((t) => t.id)).toEqual(['blue', 'red'])
    expect(Math.abs(teams[0].members.length - teams[1].members.length)).toBeLessThanOrEqual(1)
  })
  it('för få spelare eller av → inga lag', () => {
    expect(makeTeams(ids(3), 'pairs')).toBeUndefined()
    expect(makeTeams(ids(1), 'two')).toBeUndefined()
    expect(makeTeams(ids(8), 'off')).toBeUndefined()
  })
  it('högst 8 lag', () => {
    expect(makeTeams(ids(20), 'pairs')!.length).toBe(8)
  })
  it('lagpoäng = snittet, ett lag på tre får inget försprång', () => {
    const teams = [{ id: 'blue' as const, members: ['a', 'b'] }, { id: 'red' as const, members: ['c', 'd', 'e'] }]
    const r = rankTeams(teams, { a: 500, b: 300, c: 300, d: 300, e: 300 })
    expect(r.map((t) => [t.id, t.total, t.place])).toEqual([['blue', 400, 1], ['red', 300, 2]])
    expect(teamOf(teams, 'd')?.id).toBe('red')
    expect(rankTeams(teams, { a: 300, b: 300, c: 300, d: 300, e: 300 }).map((t) => t.place)).toEqual([1, 1])
  })
})

describe('avatarer', () => {
  it('fast emoji utifrån id när man inte valt', () => {
    expect(defaultAvatar('abc')).toBe(defaultAvatar('abc'))
    expect(AVATARS).toContain(defaultAvatar('xyz'))
    expect(avatarOf({ id: 'abc', avatar: '🦊' })).toBe('🦊')
  })
})
