// Anrop till /api/match, /api/me och /api/leaderboard (servern kontrollerar kontot via token).
import { accessToken } from './auth'
import { rank } from './game'
import type { PlayerStats, RoomState } from './room'

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await accessToken()
  if (!token) throw new Error('no_account')
  const res = await fetch(path, {
    ...init,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.error ?? `http_${res.status}`)
  return body as T
}

export interface HistoryRow {
  id: string
  at: string
  list: string | null
  songs: number
  players: number
  total: number
  place: number | null
  exact: number
  close: number
  guessed: number
  sumDiff: number
  bestStreak: number
}
export interface Friend { id: string; name: string | null; code: string | null; week: number }
export interface Me {
  profile: { name: string | null; code: string | null; registered: boolean; email: string | null }
  history: HistoryRow[]
  friends: Friend[]
}
export interface BoardRow { user_id: string; name: string | null; points: number; games: number; best: number; me: boolean }

export const getMe = () => call<Me>('/api/me')
export const setName = (name: string) => call<{ name: string }>('/api/me', { method: 'POST', body: JSON.stringify({ action: 'name', name }) })
export const follow = (code: string) => call<{ name: string | null }>('/api/me', { method: 'POST', body: JSON.stringify({ action: 'follow', code }) })
export const unfollow = (id: string) => call('/api/me', { method: 'POST', body: JSON.stringify({ action: 'unfollow', id }) })
export const deleteAccount = () => call('/api/me', { method: 'POST', body: JSON.stringify({ action: 'delete' }) })
export const getBoard = (scope: 'week' | 'friends') => call<{ rows: BoardRow[] }>(`/api/leaderboard?scope=${scope}`)

const REPORTED = 'ag-reported'
/** Sparar matchen i historiken – en gång per match och telefon. Misslyckas tyst (spelet påverkas aldrig). */
export async function reportMatch(s: RoomState, me: { id: string; name: string }, host: boolean, room: string) {
  if (!s.matchId || s.phase !== 'final' || !s.players.some((p) => p.id === me.id)) return
  let done: string[] = []
  try { done = JSON.parse(localStorage.getItem(REPORTED) ?? '[]') } catch { /* */ }
  if (done.includes(s.matchId)) return
  const ranked = rank(s.players, s.totals)
  const stat = (id: string): Partial<PlayerStats> => s.stats?.[id] ?? {}
  const body = {
    id: s.matchId, room, list: s.list, songs: s.round || s.total, pid: me.id, name: me.name, host,
    players: host
      ? ranked.map((r) => ({ pid: r.id, name: r.name, total: r.total, place: r.place, ...stat(r.id) }))
      : undefined,
  }
  try {
    await call('/api/match', { method: 'POST', body: JSON.stringify(body) })
    localStorage.setItem(REPORTED, JSON.stringify([...done, s.matchId].slice(-50)))
  } catch {
    /* inget konto eller ingen databas – spelet fungerar ändå */
  }
}
