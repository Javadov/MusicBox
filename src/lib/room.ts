import { ref, shallowRef } from 'vue'
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js'
import { decadeHint, drawSongs, makeTeams, points, rank, speedBonus, speedFactor, tokensFor, yearDiff, type Team, type TeamMode } from './game'
import { markPlayed, recentSongs } from './recent'
import { correctedYear, findClip } from './itunes'
import { CLIP_SECONDS } from './audio'
import type { MessageKey } from '../i18n'
import { hostSnapshotKey } from './session'
import { DEFAULT_LIST, getList, loadSongs, type ListId, type Song } from './songs'

// ---------- Supabase ----------
const env = import.meta.env
const url = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL
const key =
  env.VITE_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY
export const supabase: SupabaseClient | null =
  url && key ? createClient(url, key, { realtime: { params: { eventsPerSecond: 10 } } }) : null

// ---------- Typer ----------
export type Phase = 'lobby' | 'loading' | 'listen' | 'reveal' | 'final'
export interface Player {
  id: string
  name: string
  /** emoji (valfri – annars en fast emoji utifrån id) */
  avatar?: string
}
export interface RoomState {
  phase: Phase
  round: number
  total: number
  roundId: string
  audioAll: boolean
  guessSeconds: number
  /** true = gissa medan låten spelar (tiden räknas från låtstart), false = gissa efter låten */
  guessDuring?: boolean
  /** hur länge låten spelar, i sekunder (10/20/30) */
  clipSeconds?: number
  /** vilken låtlista som spelas */
  list?: ListId
  /** ms tills klippet startar, räknat från när meddelandet skickades */
  startIn?: number
  /** efter sista låten: ms tills slutresultatet visas automatiskt, räknat från när meddelandet skickades */
  finalIn?: number
  clipUrl?: string
  reveal?: {
    a: string
    t: string
    y: number
    /** film/tv-serie (Film & TV-listan) */
    f?: string
    artwork?: string
    guesses: Record<string, number | null>
    /** totala poäng för omgången (inkl. bonus) */
    pts: Record<string, number>
    /** varav snabbhetsbonus */
    bonus: Record<string, number>
    /** true = spelaren rörde hjulet men tryckte aldrig Klar!, året på hjulet räknades (utan bonus) */
    auto?: Record<string, boolean>
    /** spelade med dubbla poäng (token) */
    doubled?: Record<string, boolean>
  }
  totals: Record<string, number>
  players: Player[]
  /** tokens på (1 per 5 låtar: ledtråd, dubbla poäng, kika på dold ställning) */
  tokensOn?: boolean
  /** tokens kvar per spelare */
  tokens?: Record<string, number>
  /** värdens appversion – gäster med en annan version uppmanas uppdatera */
  v?: string
  /** lagläge: av, två och två eller två lag (lottas när matchen startar) */
  teamMode?: TeamMode
  /** lagen i matchen (bara i lagläge) */
  teams?: Team[]
  /** matchens id (rumskod + starttid) – samma för alla i rummet, används för historiken */
  matchId?: string
  /** träffsäkerhet per spelare under matchen (för historik och statistik) */
  stats?: Record<string, PlayerStats>
}

export interface PlayerStats {
  /** låtar med en gissning */
  guessed: number
  /** exakt rätt år */
  exact: number
  /** högst 2 år fel */
  close: number
  /** summa år fel */
  sumDiff: number
  /** nuvarande svit med högst 2 år fel */
  streak: number
  bestStreak: number
}
export const emptyStats = (): PlayerStats => ({ guessed: 0, exact: 0, close: 0, sumDiff: 0, streak: 0, bestStreak: 0 })

/** Uppdaterar en spelares statistik efter en låt. */
export function addToStats(st: PlayerStats, diff: number | null): PlayerStats {
  const n = { ...st }
  if (diff != null) {
    n.guessed++
    n.sumDiff += diff
    if (diff === 0) n.exact++
    if (diff <= 2) n.close++
  }
  n.streak = diff != null && diff <= 2 ? n.streak + 1 : 0
  n.bestStreak = Math.max(n.bestStreak, n.streak)
  return n
}

import { APP_VERSION } from './version'
import { track } from './analytics'
export { APP_VERSION }

export type TokenKind = 'hint' | 'double' | 'undo' | 'peek'
/** sista sekunderna går det inte att ändra sin gissning */
const UNDO_CUTOFF_MS = 1000
/** Svar från värden när en token använts – bara mottagaren visar det. */
export interface TokenAck {
  to: string
  kind: TokenKind
  roundId: string
  /** ledtråd: decenniet; kika: platsen */
  hint?: { from: number; to: number }
  peek?: { index: number; place: number; name: string; total: number; round: number }
}

/** Fel som visas för spelaren – översätts i vyn med t(key, params). */
export interface AppError {
  key: MessageKey
  params?: Record<string, string | number>
}

/** Det värden kan ställa in i lobbyn. */
export type RoomSettings = Pick<
  RoomState,
  'total' | 'audioAll' | 'guessSeconds' | 'guessDuring' | 'clipSeconds' | 'list' | 'tokensOn' | 'teamMode'
>

/** Allt värden behöver för att fortsätta en match efter att appen kraschat eller stängts. */
interface HostSnapshot {
  state: RoomState
  songs: Song[]
  songIdx: number
  current: (Song & { artwork?: string }) | null
  hostStartAt: number
  guesses: Record<string, number | null>
  guessTimes: Record<string, number>
  drafts: Record<string, number>
  members: [string, string][]
  /** värdens eget spelar-id i matchen */
  hostId: string
  /** när slutresultatet visas automatiskt (Date.now()-tid) */
  hostFinalAt?: number
  /** tokens som använts i pågående låt */
  hints?: Record<string, true>
  doubles?: Record<string, true>
  undos?: Record<string, true>
}

export const CODE_LENGTH = 4
export const makeCode = () =>
  Array.from({ length: CODE_LENGTH }, () => Math.floor(Math.random() * 10)).join('')
const uid = () => Math.random().toString(36).slice(2, 10)

/**
 * Samma telefon får samma spelar-id i ett rum, även efter omladdning eller om man går med igen.
 * Då känner värden igen spelaren och den får tillbaka sin plats och sina poäng.
 */
const PLAYER_KEY = 'ag-player'
/** spelarens låsta gissning i pågående låt – så den följer med vid omladdning */
const GUESS_KEY = 'ag-guess'
const storage = {
  get<T>(k: string): T | null {
    try {
      return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null
    } catch {
      return null
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v))
    } catch {
      /* ingen lagring */
    }
  },
}
function playerId(code: string): string {
  try {
    const saved = JSON.parse(localStorage.getItem(PLAYER_KEY) ?? 'null') as { code?: string; id?: string } | null
    if (saved?.code === code && saved.id) return saved.id
    const id = uid()
    localStorage.setItem(PLAYER_KEY, JSON.stringify({ code, id }))
    return id
  } catch {
    return uid() // ingen lagring (privat läge, tester)
  }
}
const START_DELAY = 3000
/** paus mellan att alla tryckt Klar! och avslöjandet */
const ALL_IN_PAUSE = 600
/** efter sista låtens svar visas slutresultatet automatiskt efter så här lång tid */
export const AUTO_FINAL_MS = 5000

/** Låtens speltid i sekunder (äldre rum utan inställningen spelar 10 s). */
export const clipLength = (s: { clipSeconds?: number }) => s.clipSeconds ?? CLIP_SECONDS

/** När gissningen öppnar och stänger, i sekunder från att klippet startar. */
export function guessWindow(s: { guessSeconds: number; guessDuring?: boolean; clipSeconds?: number }) {
  const opens = s.guessDuring ? 0 : clipLength(s)
  return { opens, closes: opens + s.guessSeconds }
}

export function useRoom(code: string, name: string, isHost: boolean, avatar?: string) {
  // Värden fortsätter en sparad match? Då är värden samma spelare som förut.
  const snap = isHost ? storage.get<HostSnapshot>(hostSnapshotKey(code)) : null
  const me: Player = { id: snap?.hostId ?? playerId(code), name, avatar }
  /** spelarnas avatarer (från närvaron) */
  const avatars = new Map<string, string>()
  const state = ref<RoomState | null>(null)
  const present = ref<(Player & { host: boolean })[]>([])
  const connected = ref(false)
  /** true när en tidigare fungerande anslutning tillfälligt har brutits (t.ex. appen låg i bakgrunden) */
  const reconnecting = ref(false)
  const error = ref<AppError | null>(null)
  /** lokal Date.now()-tid då klippet startar */
  const startAt = ref(0)
  /** lokal Date.now()-tid då slutresultatet visas automatiskt (0 = inte aktuellt) */
  const finalAt = ref(0)
  const myGuess = ref<{ roundId: string; year: number } | null>(null)

  // ---------- Mina tokens (det värden svarat) – sparas så det överlever omladdning ----------
  const TOKEN_KEY = 'ag-tokens'
  type MyTokens = {
    hint: { roundId: string; from: number; to: number } | null
    double: string | null // roundId
    undo?: string | null // roundId
    lastPeek: (NonNullable<TokenAck['peek']> & { roundId: string }) | null
    peeked: { roundId: string; index: number[] }
  }
  const savedTokens = storage.get<MyTokens & { code: string }>(TOKEN_KEY)
  const mine = ref<MyTokens>(
    savedTokens?.code === code
      ? savedTokens
      : { hint: null, double: null, lastPeek: null, peeked: { roundId: '', index: [] } },
  )
  function onTokenAck(ack: TokenAck) {
    track('token', { kind: ack.kind }, code)
    const m = { ...mine.value }
    if (ack.kind === 'hint' && ack.hint) m.hint = { roundId: ack.roundId, ...ack.hint }
    if (ack.kind === 'double') m.double = ack.roundId
    if (ack.kind === 'undo') {
      // gissningen är borta hos värden – lås upp hjulet igen (året står kvar)
      m.undo = ack.roundId
      if (myGuess.value?.roundId === ack.roundId) myGuess.value = null
      storage.set(GUESS_KEY, null)
    }
    if (ack.kind === 'peek' && ack.peek) {
      m.lastPeek = { ...ack.peek, roundId: ack.roundId }
      const same = m.peeked.roundId === ack.roundId
      m.peeked = { roundId: ack.roundId, index: [...(same ? m.peeked.index : []), ack.peek.index] }
    }
    mine.value = m
    storage.set(TOKEN_KEY, { code, ...m })
  }
  const channel = shallowRef<RealtimeChannel | null>(null)

  // värdens interna data
  /** alla som varit i lobbyn inför den här matchen (id → namn) */
  const members = new Map<string, string>()
  let songs: Song[] = []
  let songIdx = 0
  let current: (Song & { artwork?: string }) | null = null
  let hostStartAt = 0
  let guesses: Record<string, number | null> = {}
  /** ms från klippstart till att gissningen kom fram till värden */
  let guessTimes: Record<string, number> = {}
  /** året som står på hjulet hos spelare som rört det men inte tryckt Klar! */
  let drafts: Record<string, number> = {}
  /** spelare som använt ledtråd / dubbla poäng i pågående låt */
  let hints: Record<string, true> = {}
  let doubles: Record<string, true> = {}
  let undos: Record<string, true> = {}
  let draftTimer: ReturnType<typeof setTimeout> | undefined
  let revealTimer: ReturnType<typeof setTimeout> | undefined
  let hostFinalAt = 0
  /** när matchen startade (för statistik över matchlängd) */
  let gameStartedAt = 0

  const onState = ref<((s: RoomState) => void) | null>(null)
  /** senaste året på hjulet (för att skicka om om värden startar om) */
  let lastDraft: { roundId: string; year: number } | null = null

  // ---------- Värden fortsätter en sparad match ----------
  if (snap?.state) {
    songs = snap.songs
    songIdx = snap.songIdx
    current = snap.current
    hostStartAt = snap.hostStartAt
    hostFinalAt = snap.hostFinalAt ?? 0
    guesses = snap.guesses
    guessTimes = snap.guessTimes
    drafts = snap.drafts
    hints = snap.hints ?? {}
    doubles = snap.doubles ?? {}
    undos = snap.undos ?? {}
    for (const [id, n] of snap.members) members.set(id, n)
    state.value = snap.state
    startAt.value = hostStartAt
    const g = storage.get<{ code: string; roundId: string; year: number }>(GUESS_KEY)
    if (g?.code === code && g.roundId === snap.state.roundId) myGuess.value = { roundId: g.roundId, year: g.year }
  }
  /** true om värden fortsätter en sparad match i stället för att börja om */
  const resumed = !!snap?.state

  function persist() {
    if (!isHost || !state.value) return
    const data: HostSnapshot = {
      state: state.value, songs, songIdx, current, hostStartAt, guesses, guessTimes, drafts, members: [...members], hints, doubles, undos,
      hostId: me.id,
      hostFinalAt,
    }
    storage.set(hostSnapshotKey(code), data)
  }

  /** Körs när värden är ansluten igen efter en omstart av appen. */
  function resume() {
    const s = state.value
    if (!s) return hostLobby()
    onState.value?.(s) // starta värdens eget ljud/visning
    if (s.phase === 'loading') {
      if (!songs.length) return hostAgain() // kraschade innan låtlistan hunnit laddas
      return hostNext()
    }
    sendSnapshot()
    // gissningar som skickades medan värden var borta kom aldrig fram – be om dem igen
    channel.value?.send({ type: 'broadcast', event: 'resync', payload: { roundId: s.roundId } })
    if (s.phase === 'listen') {
      const closesAt = hostStartAt + guessWindow(s).closes * 1000
      clearTimeout(revealTimer)
      revealTimer = setTimeout(hostReveal, Math.max(0, closesAt - Date.now()))
    }
    if (s.phase === 'reveal' && hostFinalAt) {
      clearTimeout(revealTimer)
      revealTimer = setTimeout(hostFinal, Math.max(0, hostFinalAt - Date.now()))
    }
  }

  function apply(s: RoomState) {
    const newRound = s.phase === 'listen' && s.roundId !== state.value?.roundId
    state.value = s
    finalAt.value = s.phase === 'reveal' && s.finalIn != null ? Date.now() + s.finalIn : 0
    if (newRound) {
      startAt.value = Date.now() + (s.startIn ?? 0)
      // redan gissat i den här låten (före en omladdning)? Då gäller den gissningen.
      const saved = storage.get<{ code: string; roundId: string; year: number }>(GUESS_KEY)
      if (saved?.code === code && saved.roundId === s.roundId) myGuess.value = { roundId: saved.roundId, year: saved.year }
    }
    onState.value?.(s)
  }

  function send(s: RoomState) {
    apply(s)
    persist()
    channel.value?.send({ type: 'broadcast', event: 'state', payload: s })
  }

  function connect() {
    if (!supabase) {
      error.value = { key: 'err.noSupabase' }
      return
    }
    const ch = supabase.channel(`arsgissaren-${code}`, {
      config: { broadcast: { self: false }, presence: { key: me.id } },
    })
    ch.on('presence', { event: 'sync' }, () => {
      const ps = ch.presenceState<{ name: string; host: boolean; avatar?: string }>()
      // senaste posten gäller (spelaren kan ha bytt alias i lobbyn)
      present.value = Object.entries(ps).map(([id, metas]) => {
        const m = metas[metas.length - 1]
        if (m?.avatar) avatars.set(id, m.avatar)
        return { id, name: m?.name ?? '?', host: !!m?.host, avatar: m?.avatar }
      })
      if (isHost && state.value?.phase === 'lobby') {
        for (const p of present.value) members.set(p.id, p.name)
        hostLobby()
      }
    })
    ch.on('broadcast', { event: 'state' }, ({ payload }) => {
      if (!isHost) {
        apply(payload as RoomState)
        selfCheck()
      }
    })
    ch.on('broadcast', { event: 'hello' }, () => {
      if (isHost) sendSnapshot()
    })
    ch.on('broadcast', { event: 'guess' }, ({ payload }) => {
      if (isHost) hostGuess(payload.id, payload.roundId, payload.year)
    })
    ch.on('broadcast', { event: 'bye' }, ({ payload }) => {
      // tryckte Lämna i lobbyn – ska inte räknas med när matchen startar
      if (isHost && state.value?.phase === 'lobby') members.delete(payload.id)
    })
    ch.on('broadcast', { event: 'claim' }, ({ payload }) => {
      if (isHost) hostClaim(payload.id, payload.name, payload.avatar)
    })
    ch.on('broadcast', { event: 'token' }, ({ payload }) => {
      if (isHost) hostToken(payload.id, payload.kind, payload.roundId, payload.index)
    })
    ch.on('broadcast', { event: 'tokenAck' }, ({ payload }) => {
      if ((payload as TokenAck).to === me.id) onTokenAck(payload as TokenAck)
    })
    ch.on('broadcast', { event: 'resync' }, ({ payload }) => {
      // värden har startat om – skicka vår gissning (eller året på hjulet) igen
      if (isHost) return
      if (myGuess.value?.roundId === payload.roundId)
        ch.send({ type: 'broadcast', event: 'guess', payload: { id: me.id, ...myGuess.value } })
      else if (lastDraft?.roundId === payload.roundId)
        ch.send({ type: 'broadcast', event: 'draft', payload: { id: me.id, ...lastDraft } })
    })
    ch.on('broadcast', { event: 'draft' }, ({ payload }) => {
      if (isHost) hostDraft(payload.id, payload.roundId, payload.year)
    })
    const connectTimer = setTimeout(() => {
      if (!connected.value && !error.value)
        error.value = { key: 'err.noContact' }
    }, 10000)
    ch.subscribe(async (status, err) => {
      if (err) console.error('[realtime]', status, err)
      if (status === 'SUBSCRIBED') {
        clearTimeout(connectTimer)
        const wasReconnect = connected.value
        connected.value = true
        reconnecting.value = false
        error.value = null
        await ch.track({ name: me.name, host: isHost, avatar: me.avatar })
        if (isHost && resumed && !wasReconnect) {
          resume()
        } else if (isHost) {
          hostLobby()
          if (wasReconnect) sendSnapshot() // gäster kan ha missat något medan värden var borta
        } else if (wasReconnect) {
          ch.send({ type: 'broadcast', event: 'hello', payload: {} }) // be värden om senaste läget
        } else {
          ch.send({ type: 'broadcast', event: 'hello', payload: {} })
          setTimeout(() => {
            if (!state.value) error.value = { key: 'err.noRoom', params: { code } }
          }, 5000)
        }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        if (!channel.value) return // vi lämnade rummet själva
        if (connected.value) {
          // Har fungerat tidigare – Supabase återansluter av sig själv, visa bara en diskret notis
          reconnecting.value = true
        } else {
          clearTimeout(connectTimer)
          error.value = { key: 'err.connect', params: { status: status + (err?.message ? ': ' + err.message : '') } }
        }
      }
    })
    channel.value = ch
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
  }

  /** iOS fryser webbsockets i bakgrunden – väck anslutningen direkt när appen visas igen. */
  function onVisible() {
    if (document.visibilityState !== 'visible' || !supabase || !channel.value) return
    if (!supabase.realtime.isConnected()) {
      reconnecting.value = true
      supabase.realtime.connect()
    }
  }

  function sendSnapshot() {
    if (!state.value) return
    const s = { ...state.value }
    if (s.phase === 'listen') s.startIn = hostStartAt - Date.now()
    if (s.phase === 'reveal' && s.finalIn != null) s.finalIn = Math.max(0, hostFinalAt - Date.now())
    channel.value?.send({ type: 'broadcast', event: 'state', payload: s })
  }

  // ---------- Självläkning (gäst) ----------
  /** var med i lobbyn inför den här matchen – har då rätt att vara med */
  let sawLobby = false
  let lastClaim = 0
  let lobbyCheck: ReturnType<typeof setTimeout> | undefined
  function selfCheck() {
    const s = state.value
    if (!s || isHost) return
    const listed = s.players.some((p) => p.id === me.id)
    if (s.phase === 'lobby') {
      sawLobby = true
      // syns vi inte i värdens lista? anmäl oss igen (närvaron kan ha tappats)
      clearTimeout(lobbyCheck)
      if (!listed)
        lobbyCheck = setTimeout(() => {
          if (state.value?.phase === 'lobby' && !state.value.players.some((p) => p.id === me.id))
            channel.value?.track({ name: me.name, host: false, avatar: me.avatar })
        }, 2500)
      return
    }
    // matchen har startat utan oss trots att vi var i lobbyn – be om vår plats
    if (!listed && sawLobby && s.phase !== 'final' && Date.now() - lastClaim > 3000) {
      lastClaim = Date.now()
      channel.value?.send({ type: 'broadcast', event: 'claim', payload: { id: me.id, name: me.name, avatar: me.avatar } })
    }
  }

  /** Värden: någon som var i lobbyn saknas i matchen – släpp in (behåller ev. poäng). */
  function hostClaim(id: string, name: string, avatar?: string) {
    const s = state.value
    if (!s || s.phase === 'lobby' || s.phase === 'final' || s.players.some((p) => p.id === id)) return
    members.set(id, name)
    const next: RoomState = {
      ...s,
      players: [...s.players, { id, name, avatar }],
      totals: { ...s.totals, [id]: s.totals[id] ?? 0 },
      tokens: s.tokensOn ? { ...s.tokens, [id]: s.tokens?.[id] ?? tokensFor(s.total) } : s.tokens,
    }
    apply(next)
    persist()
    sendSnapshot()
  }

  /** Byt alias (i lobbyn): närvaron uppdateras, värden ser det nya namnet direkt. */
  function rename(n: string) {
    const name = n.trim().replace(/\s+/g, ' ').slice(0, 16)
    if (!name || name === me.name) return
    me.name = name
    channel.value?.track({ name, host: isHost, avatar: me.avatar })
  }

  /** Byt avatar (i lobbyn) */
  function setAvatar(a: string) {
    if (a === me.avatar) return
    me.avatar = a
    avatars.set(me.id, a)
    channel.value?.track({ name: me.name, host: isHost, avatar: a })
  }

  function leave() {
    clearTimeout(lobbyCheck)
    channel.value?.send({ type: 'broadcast', event: 'bye', payload: { id: me.id } })
    clearTimeout(draftTimer)
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
    clearTimeout(revealTimer)
    channel.value?.unsubscribe()
    channel.value = null
  }

  // ---------- Spelare ----------
  function guess(year: number) {
    const s = state.value
    if (!s || s.phase !== 'listen' || myGuess.value?.roundId === s.roundId) return
    myGuess.value = { roundId: s.roundId, year }
    storage.set(GUESS_KEY, { code, ...myGuess.value })
    clearTimeout(draftTimer)
    if (isHost) hostGuess(me.id, s.roundId, year)
    else channel.value?.send({ type: 'broadcast', event: 'guess', payload: { id: me.id, roundId: s.roundId, year } })
  }

  /** Använd en token: ledtråd/dubbla poäng under låten, kika (plats `index`) efter låten. */
  function useToken(kind: TokenKind, index?: number) {
    const s = state.value
    if (!s?.tokensOn || (s.tokens?.[me.id] ?? 0) <= 0) return
    if (isHost) return hostToken(me.id, kind, s.roundId, index)
    channel.value?.send({ type: 'broadcast', event: 'token', payload: { id: me.id, kind, roundId: s.roundId, index } })
  }

  /** Året som står på hjulet just nu (spelaren har rört det men inte tryckt Klar!). */
  function draft(year: number) {
    const s = state.value
    if (!s || s.phase !== 'listen' || myGuess.value?.roundId === s.roundId) return
    if (isHost) return hostDraft(me.id, s.roundId, year)
    // samla ihop snabba ändringar medan man drar
    clearTimeout(draftTimer)
    const roundId = s.roundId
    lastDraft = { roundId, year }
    draftTimer = setTimeout(
      () => channel.value?.send({ type: 'broadcast', event: 'draft', payload: { id: me.id, roundId, year } }),
      250,
    )
  }

  // ---------- Värd ----------
  function base(): RoomState {
    return (
      state.value ?? {
        phase: 'lobby',
        round: 0,
        total: 10,
        roundId: '',
        audioAll: true,
        guessSeconds: 20,
        guessDuring: false,
        clipSeconds: CLIP_SECONDS,
        list: DEFAULT_LIST,
        tokensOn: true,
        totals: {},
        players: [],
        v: APP_VERSION,
      }
    )
  }

  function hostLobby() {
    const s = base()
    if (s.phase !== 'lobby') return
    send({ ...s, players: present.value.map(({ id, name }) => ({ id, name })) })
  }

  function hostSettings(settings: Partial<RoomSettings>) {
    if (base().phase !== 'lobby') return // inställningar ändras bara i lobbyn
    send({ ...base(), ...settings })
  }

  async function hostStart() {
    const s = base()
    // Alla som varit i lobbyn är med – även den som tappade anslutningen precis nu.
    // Efter start kommer bara de här spelarna in igen (nya får vänta till nästa omgång).
    for (const p of present.value) members.set(p.id, p.name)
    const players: Player[] = [...members].map(([id, name]) => ({ id, name, avatar: avatars.get(id) }))
    const teams = makeTeams(players.map((p) => p.id), s.teamMode ?? 'off')
    // visa "laddar" direkt medan låtlistan hämtas
    const tokens = s.tokensOn ? Object.fromEntries(players.map((p) => [p.id, tokensFor(s.total)])) : {}
    gameStartedAt = Date.now()
    track('game_started', {
      players: players.length, total: s.total, list: s.list, guessDuring: !!s.guessDuring,
      clipSeconds: s.clipSeconds, tokensOn: !!s.tokensOn, teamMode: s.teamMode ?? 'off', audioAll: !!s.audioAll,
      guessSeconds: s.guessSeconds,
    }, code)
    send({
      ...s, phase: 'loading', players, tokens, teams, totals: Object.fromEntries(players.map((p) => [p.id, 0])), round: 0,
      matchId: `${code}-${gameStartedAt}`, stats: Object.fromEntries(players.map((p) => [p.id, emptyStats()])),
    })
    try {
      songs = drawSongs(await loadSongs(s.list ?? DEFAULT_LIST), s.total, Math.random, recentSongs())
    } catch {
      error.value = { key: 'err.list' }
      return hostFinal()
    }
    songIdx = 0
    hostNext()
  }

  async function hostNext() {
    const s = base()
    if (s.round >= s.total) return hostFinal()
    clearTimeout(revealTimer)
    send({ ...s, phase: 'loading', reveal: undefined })
    const countries = getList(s.list).countries
    let clip = null
    while (!clip && songIdx < songs.length) {
      current = songs[songIdx++]
      clip = await findClip(current, countries)
      if (clip) {
        markPlayed(current)
        current = { ...current, y: correctedYear(current, clip), artwork: clip.artwork }
      }
    }
    if (!clip || !current) {
      error.value = { key: 'err.clips' }
      return hostFinal()
    }
    // förladda nästa i bakgrunden
    if (songs[songIdx]) findClip(songs[songIdx], countries)
    guesses = {}
    guessTimes = {}
    drafts = {}
    hints = {}
    doubles = {}
    undos = {}
    hostStartAt = Date.now() + START_DELAY
    const ns: RoomState = {
      ...base(),
      phase: 'listen',
      round: s.round + 1,
      roundId: uid(),
      clipUrl: clip.previewUrl,
      startIn: START_DELAY,
      reveal: undefined,
    }
    send(ns)
    revealTimer = setTimeout(hostReveal, START_DELAY + guessWindow(ns).closes * 1000)
  }

  function hostGuess(id: string, roundId: string, year: number) {
    const s = state.value
    if (!s || s.phase !== 'listen' || s.roundId !== roundId || id in guesses) return
    guesses[id] = year
    // tid räknas från att gissningen öppnade (låtstart eller låtslut beroende på inställning)
    guessTimes[id] = Math.max(0, Date.now() - hostStartAt - guessWindow(s).opens * 1000)
    persist()
    // Bara anslutna spelare räknas – den som tappat nätet ska inte hålla upp de andra
    const online = new Set(present.value.map((p) => p.id))
    const allIn = s.players.filter((p) => online.has(p.id) || p.id === me.id).every((p) => p.id in guesses)
    if (allIn) {
      clearTimeout(revealTimer)
      // Alla har tryckt Klar! – avslöja direkt (låten stoppas), ingen anledning att lyssna klart.
      // Aldrig innan gissningen öppnat, och en kort paus så att den sista ser att det låstes.
      const opensAt = hostStartAt + guessWindow(s).opens * 1000
      const wait = Math.max(0, opensAt - Date.now()) + ALL_IN_PAUSE
      revealTimer = setTimeout(hostReveal, wait)
    }
  }

  /**
   * En spelare använder en token. Värden kontrollerar att den finns och är tillåten just nu,
   * drar av den och svarar bara den spelaren (ledtråd/kika).
   */
  function hostToken(id: string, kind: TokenKind, roundId: string, index?: number) {
    const s = state.value
    if (!s?.tokensOn || s.roundId !== roundId || !s.players.some((p) => p.id === id)) return
    if ((s.tokens?.[id] ?? 0) <= 0) return
    const ack: TokenAck = { to: id, kind, roundId }
    if (kind !== 'peek') {
      // under låten: högst EN token per låt (ledtråd, dubbla poäng eller ändra gissning)
      if (s.phase !== 'listen' || !current || hints[id] || doubles[id] || undos[id]) return
      if (kind === 'undo') {
        // bara efter Klar!, medan man väntar på de andra och det finns tid kvar
        const closesAt = hostStartAt + guessWindow(s).closes * 1000
        if (!(id in guesses) || Date.now() > closesAt - UNDO_CUTOFF_MS) return
        delete guesses[id]
        delete guessTimes[id]
        undos[id] = true
        // var alla klara stod avslöjandet på tur – vänta in den nya gissningen (eller tiden)
        clearTimeout(revealTimer)
        revealTimer = setTimeout(hostReveal, Math.max(0, closesAt - Date.now()))
      } else {
        if (id in guesses) return // ledtråd/dubbla bara innan man tryckt Klar!
        if (kind === 'hint') {
          hints[id] = true
          ack.hint = decadeHint(current.y)
        } else doubles[id] = true
      }
    } else {
      // kika: efter en låt, på en plats i den dolda ställningen
      if (s.phase !== 'reveal' || index == null) return
      const row = rank(s.players, s.totals)[index]
      if (!row) return
      ack.peek = { index, place: row.place, name: row.name, total: row.total, round: s.round }
    }
    const next = { ...s, tokens: { ...s.tokens, [id]: (s.tokens?.[id] ?? 0) - 1 } }
    apply(next)
    persist()
    sendSnapshot()
    if (id === me.id) onTokenAck(ack)
    else channel.value?.send({ type: 'broadcast', event: 'tokenAck', payload: ack })
  }

  function hostDraft(id: string, roundId: string, year: number) {
    const s = state.value
    if (!s || s.phase !== 'listen' || s.roundId !== roundId || id in guesses) return
    drafts[id] = year
    persist()
  }

  function hostReveal() {
    const s = base()
    if (s.phase !== 'listen' || !current) return
    const g: Record<string, number | null> = {}
    const pts: Record<string, number> = {}
    const bonus: Record<string, number> = {}
    const auto: Record<string, boolean> = {}
    const totals = { ...s.totals }
    const stats = { ...(s.stats ?? {}) }
    const windowMs = s.guessSeconds * 1000
    for (const p of s.players) {
      // Tryckte inte Klar! men rörde hjulet → året på hjulet räknas, utan snabbhetsbonus
      auto[p.id] = !(p.id in guesses) && p.id in drafts
      g[p.id] = guesses[p.id] ?? drafts[p.id] ?? null
      const speed = p.id in guessTimes ? speedFactor(guessTimes[p.id], windowMs) : null
      const x = doubles[p.id] ? 2 : 1 // token: dubbla poäng
      pts[p.id] = points(g[p.id], current.y, speed) * x
      bonus[p.id] = speedBonus(g[p.id], current.y, speed) * x
      totals[p.id] = (totals[p.id] ?? 0) + pts[p.id]
      stats[p.id] = addToStats(stats[p.id] ?? emptyStats(), yearDiff(g[p.id], current.y))
    }
    // sista låten: visa slutresultatet automatiskt efter en stund (värden kan trycka direkt)
    const last = s.round >= s.total
    hostFinalAt = last ? Date.now() + AUTO_FINAL_MS : 0
    send({
      ...s,
      phase: 'reveal',
      totals,
      stats,
      finalIn: last ? AUTO_FINAL_MS : undefined,
      reveal: {
        a: current.a, t: current.t, y: current.y, f: current.f, artwork: current.artwork, guesses: g, pts, bonus, auto,
        doubled: Object.fromEntries(Object.keys(doubles).map((id) => [id, true])),
      },
    })
    if (last) {
      clearTimeout(revealTimer)
      revealTimer = setTimeout(hostFinal, AUTO_FINAL_MS)
    }
  }

  function hostFinal() {
    clearTimeout(revealTimer)
    hostFinalAt = 0
    if (base().phase === 'final') return
    const done = base()
    track('game_finished', {
      players: done.players.length, rounds: done.round, total: done.total, list: done.list,
      durationSec: gameStartedAt ? Math.round((Date.now() - gameStartedAt) / 1000) : undefined,
    }, code)
    send({ ...base(), phase: 'final', finalIn: undefined })
  }

  function hostAgain() {
    clearTimeout(revealTimer)
    // ny omgång: de som är i rummet nu (även de som väntat under förra matchen)
    members.clear()
    for (const p of present.value) members.set(p.id, p.name)
    send({ ...base(), phase: 'lobby', round: 0, totals: {}, reveal: undefined, matchId: undefined, stats: undefined, teams: undefined })
    hostLobby()
  }

  return {
    me,
    state,
    present,
    finalAt,
    mine,
    useToken,
    connected,
    reconnecting,
    resumed,
    error,
    startAt,
    myGuess,
    onState,
    connect,
    leave,
    guess,
    draft,
    hostSettings,
    hostStart,
    hostNext,
    hostReveal,
    hostFinal,
    hostAgain,
    rename,
    setAvatar,
  }
}
