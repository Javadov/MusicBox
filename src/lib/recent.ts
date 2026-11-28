// Låtar som spelats nyligen på den här telefonen – väljs bara om det behövs, så nästa match känns ny.
import { songKey } from './game'
import type { Song } from './songs'

const KEY = 'ag-recent'
const MAX = 400

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export const recentSongs = (): Set<string> => new Set(read())

export function markPlayed(song: Song) {
  try {
    const k = songKey(song)
    const list = [k, ...read().filter((x) => x !== k)].slice(0, MAX)
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    /* ingen lagring */
  }
}
