import { beforeEach, describe, expect, it, vi } from 'vitest'

const sent: { endpoint: string; payload: { title: string; body: string } }[] = []
vi.mock('web-push', () => ({
  default: {
    setVapidDetails: vi.fn(),
    sendNotification: vi.fn(async (sub: { endpoint: string }, payload: string) => void sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) })),
  },
}))

// Dag i dag enligt servern
const today = Math.floor((Date.now() - Date.UTC(2026, 11, 2)) / 864e5) + 1
const subs = [
  { endpoint: 'https://p/a', user_id: 'A', p256dh: 'k', auth: 'a', lang: 'sv', daily: true, streak: true }, // svit 3, ej spelat i dag
  { endpoint: 'https://p/b', user_id: 'B', p256dh: 'k', auth: 'a', lang: 'en', daily: true, streak: true }, // har spelat i dag
  { endpoint: 'https://p/c', user_id: 'C', p256dh: 'k', auth: 'a', lang: 'tr', daily: true, streak: true }, // svit 1 – ingen svitnotis
  { endpoint: 'https://p/d', user_id: null, p256dh: 'k', auth: 'a', lang: 'az', daily: true, streak: true },
]
const results = [
  { user_id: 'A', day: today - 1 }, { user_id: 'A', day: today - 2 }, { user_id: 'A', day: today - 3 },
  { user_id: 'B', day: today }, { user_id: 'B', day: today - 1 }, { user_id: 'B', day: today - 2 },
  { user_id: 'C', day: today - 1 },
]
// en liten låtsas-Supabase
const q = (rows: unknown[]) => {
  const b: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'in', 'gte', 'update', 'delete']) b[m] = () => b
  b.then = (r: (v: { data: unknown[] }) => unknown) => r({ data: rows })
  return b
}
vi.mock('../api/_analytics.js', () => ({
  db: () => ({ from: (t: string) => q(t === 'push_subscriptions' ? subs : results) }),
  sameSecret: (a: string, b: string) => a === b,
}))
vi.mock('../api/_account.js', () => ({ session: vi.fn(), json: (b: unknown, s = 200) => Response.json(b, { status: s }) }))

process.env.VAPID_PUBLIC_KEY = 'pub'
process.env.VAPID_PRIVATE_KEY = 'priv'
process.env.CRON_SECRET = 'hemlig'
// @ts-expect-error – JS-fil utan typer
const { GET } = await import('../api/push.js')
const run = (task: string, auth = 'Bearer hemlig') =>
  GET(new Request(`https://x.app/api/push?task=${task}`, { headers: { authorization: auth } }))

beforeEach(() => void (sent.length = 0))

describe('utskick', () => {
  it('kräver CRON_SECRET', async () => {
    expect((await run('daily', 'Bearer fel')).status).toBe(401)
    expect(sent).toHaveLength(0)
  })
  it('dagens låtar: alla som inte redan spelat i dag, på sitt språk', async () => {
    const res = await (await run('daily')).json()
    expect(sent.map((s) => s.endpoint).sort()).toEqual(['https://p/a', 'https://p/c', 'https://p/d'])
    expect(sent.find((s) => s.endpoint.endsWith('/a'))!.payload.title).toBe(`Dagens 5 låtar #${today} 🎵`)
    expect(sent.find((s) => s.endpoint.endsWith('/c'))!.payload.title).toContain('Günün 5 şarkısı')
    expect(res.sent).toBe(3)
  })
  it('svit i fara: bara svit på minst 2 dagar som inte spelat i dag', async () => {
    await run('streak')
    expect(sent.map((s) => s.endpoint)).toEqual(['https://p/a'])
    expect(sent[0].payload.title).toBe('🔥 3 dagar i rad')
  })
  it('publika nyckeln utan task', async () => {
    expect(await (await GET(new Request('https://x.app/api/push'))).json()).toEqual({ key: 'pub' })
  })
})
