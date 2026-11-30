// Statistik och utmärkelser räknas fram ur historiken (inget extra sparas).
import type { HistoryRow } from './account'

export interface Summary {
  games: number
  wins: number
  /** andel vinster i matcher med minst två spelare (0–1) */
  winRate: number
  avgPoints: number
  bestScore: number
  /** snitt år fel per gissning */
  avgDiff: number | null
  exact: number
  close: number
  bestStreak: number
}

const isWin = (r: HistoryRow) => r.place === 1 && r.players >= 2

export function summarize(rows: HistoryRow[]): Summary {
  const games = rows.length
  const multi = rows.filter((r) => r.players >= 2)
  const wins = multi.filter(isWin).length
  const guessed = rows.reduce((n, r) => n + r.guessed, 0)
  const sumDiff = rows.reduce((n, r) => n + r.sumDiff, 0)
  return {
    games,
    wins,
    winRate: multi.length ? wins / multi.length : 0,
    avgPoints: games ? Math.round(rows.reduce((n, r) => n + r.total, 0) / games) : 0,
    bestScore: rows.reduce((m, r) => Math.max(m, r.total), 0),
    avgDiff: guessed ? Math.round((sumDiff / guessed) * 10) / 10 : null,
    exact: rows.reduce((n, r) => n + r.exact, 0),
    close: rows.reduce((n, r) => n + r.close, 0),
    bestStreak: rows.reduce((m, r) => Math.max(m, r.bestStreak), 0),
  }
}

export interface Achievement {
  id: string
  icon: string
  /** hur långt man kommit, 0–1 */
  progress: number
  done: boolean
}

/** Utmärkelserna: namn och beskrivning finns i översättningarna (ach.<id> och ach.<id>.d). */
const RULES: { id: string; icon: string; value: (s: Summary, rows: HistoryRow[]) => number; goal: number }[] = [
  { id: 'first_game', icon: '🎧', value: (s) => s.games, goal: 1 },
  { id: 'first_win', icon: '🏆', value: (s) => s.wins, goal: 1 },
  { id: 'bullseye', icon: '🎯', value: (s) => s.exact, goal: 1 },
  { id: 'streak5', icon: '🔥', value: (s) => s.bestStreak, goal: 5 },
  { id: 'games10', icon: '📀', value: (s) => s.games, goal: 10 },
  { id: 'exact10', icon: '🎼', value: (s) => s.exact, goal: 10 },
  { id: 'score1000', icon: '⭐', value: (s) => s.bestScore, goal: 1000 },
  { id: 'team_win', icon: '🤝', value: (_s, rows) => rows.filter((r) => r.team && r.teamPlace === 1).length, goal: 1 },
  { id: 'hat_trick', icon: '🎩', value: (_s, rows) => rows.reduce((m, r) => Math.max(m, r.exact), 0), goal: 3 },
  { id: 'wins10', icon: '👑', value: (s) => s.wins, goal: 10 },
  { id: 'games50', icon: '💿', value: (s) => s.games, goal: 50 },
  { id: 'streak10', icon: '⚡', value: (s) => s.bestStreak, goal: 10 },
  { id: 'exact50', icon: '🧠', value: (s) => s.exact, goal: 50 },
]

export function achievements(rows: HistoryRow[]): Achievement[] {
  const s = summarize(rows)
  return RULES.map((r) => {
    const v = r.value(s, rows)
    return { id: r.id, icon: r.icon, progress: Math.min(1, v / r.goal), done: v >= r.goal }
  })
}
