// Avatarer: en emoji per spelare. Den som inte valt får en fast emoji utifrån sitt id.
export const AVATARS = [
  '🎸', '🎹', '🥁', '🎺', '🎷', '🎻', '🎤', '🎧', '📻', '💿', '📼', '🪩',
  '🦊', '🐼', '🐸', '🦁', '🐙', '🦄', '🐝', '🦉', '🐧', '🐯', '🐨', '🦖',
  '🌵', '🍉', '🍕', '🌮', '🚀', '⚡', '🔥', '👑', '🌈', '🍀', '🎩', '👽',
]

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
export const defaultAvatar = (id: string) => AVATARS[hash(id) % AVATARS.length]
export const avatarOf = (p: { id: string; avatar?: string | null }) => p.avatar || defaultAvatar(p.id)

const KEY = 'ag-avatar'
export function loadAvatar(): string | undefined {
  try { return localStorage.getItem(KEY) ?? undefined } catch { return undefined }
}
export function saveAvatar(a: string) {
  try { localStorage.setItem(KEY, a) } catch { /* */ }
}
