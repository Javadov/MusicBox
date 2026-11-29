import { describe, it, expect, vi, afterEach } from 'vitest'
// @ts-expect-error – JS-fil utan typer (Vercel-funktion)
import { cleanBatch, sameSecret } from '../api/_analytics.js'
// @ts-expect-error – JS-fil utan typer
import { GET as admin } from '../api/admin.js'
// @ts-expect-error – JS-fil utan typer
import { POST as trackApi } from '../api/track.js'

describe('statistik: /api/track', () => {
  it('släpper bara igenom kända händelser och rensar innehållet', () => {
    const events = cleanBatch({
      device: 'abc123',
      events: [
        { type: 'app_open', data: { os: 'ios', standalone: true, lang: 'sv', v: 'x'.repeat(500) } },
        { type: 'drop_table', data: {} },
        { type: 'game_started', room: '1234567890', data: { players: 4, nested: { a: 1 }, fn: 'ok', nan: NaN } },
      ],
    })
    expect(events.map((e: { type: string }) => e.type)).toEqual(['app_open', 'game_started'])
    expect(events[0].data.v).toHaveLength(80) // korta fält
    expect(events[1].room).toBe('12345678')
    expect(events[1].data).toEqual({ players: 4, fn: 'ok' }) // inga objekt eller NaN
    expect(events[0].device).toBe('abc123')
  })
  it('max 40 händelser per anrop och inga konstiga tider', () => {
    const many = cleanBatch({ events: Array.from({ length: 100 }, () => ({ type: 'token', at: 0 })) })
    expect(many).toHaveLength(40)
    expect(Date.now() - Date.parse(many[0].at)).toBeLessThan(5000) // at: 0 ersätts med nu
  })
  it('svarar 204 utan att krascha när Supabase inte är konfigurerat', async () => {
    const res = await trackApi(new Request('https://x/api/track', { method: 'POST', body: JSON.stringify({ events: [{ type: 'app_open' }] }) }))
    expect(res.status).toBe(204)
    const bad = await trackApi(new Request('https://x/api/track', { method: 'POST', body: 'inte json' }))
    expect(bad.status).toBe(400)
  })
})

describe('statistik: /api/admin', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('kräver rätt lösenord', async () => {
    vi.stubEnv('ADMIN_TOKEN', 'hemligt-lösen')
    const wrong = await admin(new Request('https://x/api/admin', { headers: { 'x-admin-token': 'fel' } }))
    expect(wrong.status).toBe(401)
    const none = await admin(new Request('https://x/api/admin'))
    expect(none.status).toBe(401)
  })
  it('är avstängd tills ADMIN_TOKEN satts', async () => {
    vi.stubEnv('ADMIN_TOKEN', '')
    const res = await admin(new Request('https://x/api/admin', { headers: { 'x-admin-token': '' } }))
    expect(res.status).toBe(503)
  })
  it('jämför lösenord säkert', () => {
    expect(sameSecret('abc', 'abc')).toBe(true)
    expect(sameSecret('abc', 'abd')).toBe(false)
    expect(sameSecret('', '')).toBe(false)
  })
})
