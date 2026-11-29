/**
 * Slår upp alla låtar i iTunes EN gång och sparar ljudklipp, omslag och iTunes-år i src/songs/*.json.
 * Då behöver spelet inte söka i iTunes under en match (Apple tillåter bara ~20 sökningar/minut).
 *
 *   npx vite-node scripts/resolve-songs.ts            # slå upp det som saknas (kan avbrytas och fortsättas)
 *   npx vite-node scripts/resolve-songs.ts --refresh  # sök om allt (t.ex. var tredje månad – Apples länkar kan ändras)
 *
 * Svaren sparas i scripts/.itunes-cache.json så att inget behöver sökas två gånger.
 * Fält som läggs till per låt:
 *   p   ljudklippets adress     art  omslag (100x100, förstoras i appen)
 *   ry  iTunes tidigaste år     id   iTunes trackId
 *   x   true = finns inte i iTunes (dras aldrig i spelet)
 * Osäkra år ("u") rättas till iTunes år om iTunes har en tidigare utgåva av samma låt.
 */
import fs from 'node:fs'
import path from 'node:path'
import { LISTS, type ListId, type Song } from '../src/lib/songs'
import { earliestYear, pickBest, type ItunesResult } from '../src/lib/itunes'

const ROOT = path.resolve(__dirname, '..')
const CACHE = path.join(ROOT, 'scripts/.itunes-cache.json')
const DELAY = 3200 // ~19 sökningar/minut
const refresh = process.argv.includes('--refresh')

type Cached = { at: number; results: ItunesResult[] }
const cache: Record<string, Cached> = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {}
const saveCache = () => fs.writeFileSync(CACHE, JSON.stringify(cache))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const startedAt = Date.now()

let requests = 0
async function search(term: string, country: string): Promise<ItunesResult[]> {
  const key = `${country}|${term.toLowerCase()}`
  const hit = cache[key]
  if (hit && !(refresh && hit.at < startedAt)) return hit.results
  const url = `https://itunes.apple.com/search?${new URLSearchParams({ term, country, media: 'music', entity: 'song', limit: '15' })}`
  for (let attempt = 0; ; attempt++) {
    await sleep(DELAY)
    requests++
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'MusicBox/1.0', accept: 'application/json' } })
      if (res.status === 429 || res.status === 403 || res.status >= 500) {
        const wait = Math.min(300_000, 60_000 * (attempt + 1))
        console.log(`  … ${res.status} från iTunes, väntar ${wait / 1000} s`)
        await sleep(wait)
        continue
      }
      const data = (await res.json()) as { results?: ItunesResult[] }
      // spara bara det vi behöver
      const results = (data.results ?? []).map((r) => ({
        artistName: r.artistName, trackName: r.trackName, previewUrl: r.previewUrl,
        artworkUrl100: r.artworkUrl100, releaseDate: r.releaseDate, trackId: (r as { trackId?: number }).trackId,
      }))
      cache[key] = { at: Date.now(), results }
      if (requests % 10 === 0) saveCache()
      return results
    } catch (e) {
      if (attempt >= 4) throw e
      await sleep(10_000)
    }
  }
}

const files: Exclude<ListId, 'english'>[] = ['international', 'soundtracks', 'svenska', 'turkce', 'azerbaycanca']
const total = { songs: 0, found: 0, missing: 0, corrected: 0 }
for (const id of files) {
  const file = path.join(ROOT, `src/songs/${id}.json`)
  const songs: (Song & Record<string, unknown>)[] = JSON.parse(fs.readFileSync(file, 'utf8'))
  const countries = LISTS.find((l) => l.id === id)!.countries
  let found = 0, missing = 0, corrected = 0
  console.log(`\n${id}: ${songs.length} låtar (söker i ${countries.join(', ')})`)
  for (const [i, song] of songs.entries()) {
    if (!refresh && (song.p || song.x)) {
      song.p ? found++ : missing++
      continue
    }
    // originalåret behålls i oy så att en ny körning kan göra om rättningen
    const base: Song = { a: song.a, t: song.t, y: (song.oy as number) ?? song.y, u: song.u, l: song.l, f: song.f }
    let best: ItunesResult | undefined
    let ry: number | undefined
    for (const c of countries) {
      const results = await search(`${song.a} ${song.t}`, c)
      best = pickBest(base, results)
      if (best?.previewUrl) {
        ry = earliestYear(base, results)
        break
      }
    }
    for (const k of ['p', 'art', 'ry', 'id', 'x']) delete song[k]
    if (best?.previewUrl) {
      song.p = best.previewUrl
      if (best.artworkUrl100) song.art = best.artworkUrl100
      if ((best as { trackId?: number }).trackId) song.id = (best as { trackId?: number }).trackId
      if (ry) song.ry = ry
      if (base.u && ry && ry < base.y) {
        song.oy = base.y
        song.y = ry
        corrected++
      }
      found++
    } else {
      song.x = true
      missing++
    }
    if ((i + 1) % 25 === 0) {
      fs.writeFileSync(file, JSON.stringify(songs, null, 0).replace(/},{/g, '},\n{'))
      saveCache()
      const left = songs.length - i - 1
      console.log(`  ${i + 1}/${songs.length} · hittade ${found} · saknas ${missing} · rättade år ${corrected} · ~${Math.round((left * DELAY * 1.3) / 60000)} min kvar i listan`)
    }
  }
  fs.writeFileSync(file, JSON.stringify(songs, null, 0).replace(/},{/g, '},\n{').replace(/^\[/, '[\n').replace(/\]$/, '\n]\n'))
  saveCache()
  console.log(`  KLAR: hittade ${found}, saknas ${missing}, rättade år ${corrected}`)
  total.songs += songs.length; total.found += found; total.missing += missing; total.corrected += corrected
}
console.log(`\nALLA LISTOR: ${total.found}/${total.songs} hittade, ${total.missing} saknas, ${total.corrected} rättade år, ${requests} sökningar`)
