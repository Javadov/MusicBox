// Låtlistor ligger som JSON i src/songs/. Året är originalsläppet (singel/album), INTE remaster/samling.
// Ljudet hämtas via iTunes Search API vid speltillfället.
export interface Song {
  a: string // artist
  t: string // titel
  y: number // år
  /** osäkert år – kontrolleras mot iTunes när låten spelas */
  u?: boolean
  /** språk för icke-engelska låtar i international.json (sv, es, fr, …) */
  l?: string
  /** film eller tv-serie (soundtracks.json) – visas vid svaret */
  f?: string
  // Förinlästa från iTunes av scripts/resolve-songs.ts – då behövs ingen sökning under spelet
  /** ljudklippets adress */
  p?: string
  /** omslag (100x100) */
  art?: string
  /** iTunes tidigaste utgivningsår */
  ry?: number
  /** iTunes trackId */
  id?: number
  /** finns inte i iTunes – dras aldrig */
  x?: boolean
  /** ursprungligt (osäkert) år innan det rättades mot iTunes */
  oy?: number
}

export const MIN_YEAR = 1960
export const MAX_YEAR = 2026

export type ListId = 'international' | 'english' | 'soundtracks' | 'svenska' | 'turkce' | 'azerbaycanca'

export interface SongList {
  id: ListId
  /** namnet visas med t(`list.${id}`) */
  flag: string
  /** iTunes-butiker att söka i, i tur och ordning */
  countries: string[]
  /** underkategori: visas som val under huvudlistan (t.ex. Film & TV under Internationell) */
  parent?: ListId
}

export const LISTS: SongList[] = [
  { id: 'international', flag: '🌍', countries: ['SE', 'US'] },
  { id: 'english', flag: '🇬🇧', countries: ['SE', 'US'], parent: 'international' },
  { id: 'soundtracks', flag: '🎬', countries: ['US', 'SE'], parent: 'international' },
  { id: 'svenska', flag: '🇸🇪', countries: ['SE', 'US'] },
  { id: 'turkce', flag: '🇹🇷', countries: ['TR', 'SE', 'US'] },
  { id: 'azerbaycanca', flag: '🇦🇿', countries: ['AZ', 'TR', 'SE', 'US'] },
]
export const DEFAULT_LIST: ListId = 'international'

export const getList = (id?: string): SongList => LISTS.find((l) => l.id === id) ?? LISTS[0]
/** Huvudlistorna i rullistan */
export const MAIN_LISTS = LISTS.filter((l) => !l.parent)
/** Underkategorier till en huvudlista */
export const subLists = (id: ListId) => LISTS.filter((l) => l.parent === id)

// Laddas först när listan behövs, så startsidan förblir snabb
const files = import.meta.glob<Song[]>('../songs/*.json', { import: 'default' })

const loaded = new Map<ListId, Promise<Song[]>>()

/** Laddar en låtlista (en gång – sedan återanvänds den). */
export function loadSongs(id: ListId): Promise<Song[]> {
  let p = loaded.get(id)
  if (!p) {
    p = loadList(id)
    p.catch(() => loaded.delete(id)) // försök igen nästa gång om det misslyckades
    loaded.set(id, p)
  }
  return p
}

async function loadList(id: ListId): Promise<Song[]> {
  if (id === 'english') return (await loadSongs('international')).filter((s) => !s.l)
  const load = files[`../songs/${id}.json`]
  if (!load) throw new Error(`Okänd låtlista: ${id}`)
  return (await load()).filter((s) => !s.x && s.y >= MIN_YEAR && s.y <= MAX_YEAR)
}
