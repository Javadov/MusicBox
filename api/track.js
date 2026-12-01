// Tar emot statistik från appen (spelarna märker inget). Skriver till Supabase med serverns nyckel.
import { cleanBatch, cleanWho, db, place, PRESENCE_ONLY } from './_analytics.js'

export async function POST(request) {
  let body
  try {
    body = JSON.parse(await request.text()) // sendBeacon skickar text/plain
  } catch {
    return new Response(null, { status: 400 })
  }
  const events = cleanBatch(body)
  const client = db()
  if (!client || !events.length) return new Response(null, { status: 204 })

  const device = events[0].device
  const who = cleanWho(body.who)
  const where = place(request)
  const beats = events.filter((e) => e.type === 'heartbeat' && e.room)
  const rest = events
    .filter((e) => !PRESENCE_ONLY.has(e.type))
    .map((e) => ({ ...e, country: where.country, name: who.name, user_id: who.uid }))
  const jobs = []
  if (rest.length) jobs.push(client.from('events').insert(rest))

  // telefonens rad i "Online nu" / "Spelare"
  if (device) {
    const last = events[events.length - 1]
    jobs.push(
      client.rpc('touch_device', {
        p: {
          device, ...who, ...where,
          active: last.type !== 'hidden',
          opens: events.filter((e) => e.type === 'app_open').length,
          events: rest.length,
        },
      }),
    )
  }

  // värdens rapport om rummet: senaste läget per rum, med vilka som är med
  const lastBeat = new Map(beats.map((b) => [b.room, b]))
  if (lastBeat.size)
    jobs.push(
      client.from('live_rooms').upsert(
        [...lastBeat.values()].map((b) => ({
          room: b.room, updated_at: b.at, phase: b.data.phase ?? null, round: b.data.round ?? null, total: b.data.total ?? null,
          players: b.data.players ?? null, online: b.data.online ?? null, list: b.data.list ?? null, lang: b.data.lang ?? null,
          v: who.v ?? b.data.v ?? null, team_mode: b.data.teamMode ?? null, country: where.country, roster: b.roster ?? null,
        })),
        { onConflict: 'room' },
      ),
    )
  const results = await Promise.all(jobs)
  const failed = results.find((r) => r.error)
  if (failed) console.error('track:', failed.error.message)
  return new Response(null, { status: 204 })
}
