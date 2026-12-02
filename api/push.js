// Notiser (webbpush).
//   GET  /api/push                 → { key } (den publika VAPID-nyckeln)
//   POST /api/push  { action: 'subscribe', subscription, lang } / { action: 'unsubscribe', endpoint }
//   GET  /api/push?task=daily|streak  → skickar dagens utskick (Vercel Cron, skyddat med CRON_SECRET)
// Miljövariabler i Vercel: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, CRON_SECRET (valfri: VAPID_SUBJECT)
import webpush from 'web-push'
import { session, json } from './_account.js'
import { db, sameSecret } from './_analytics.js'

const today = () => Math.floor((Date.now() - Date.UTC(2026, 11, 2)) / 864e5) + 1

const TEXT = {
  sv: {
    daily: (n) => [`Dagens 5 låtar #${n} 🎵`, 'Nya låtar är här – hur bra är du i dag?'],
    streak: (k) => [`🔥 ${k} dagar i rad`, 'Spela dagens låtar innan midnatt så håller sviten!'],
    welcome: () => ['Notiser är på 🔔', 'Vi säger till när dagens låtar är här.'],
  },
  en: {
    daily: (n) => [`Daily 5 #${n} 🎵`, 'New songs are here – how good are you today?'],
    streak: (k) => [`🔥 ${k}-day streak`, "Play today's songs before midnight to keep it!"],
    welcome: () => ['Notifications are on 🔔', "We'll tell you when today's songs are here."],
  },
  tr: {
    daily: (n) => [`Günün 5 şarkısı #${n} 🎵`, 'Yeni şarkılar geldi – bugün ne kadar iyisin?'],
    streak: (k) => [`🔥 ${k} gün üst üste`, 'Seriyi korumak için gece yarısından önce bugünün şarkılarını oyna!'],
    welcome: () => ['Bildirimler açık 🔔', 'Günün şarkıları geldiğinde haber vereceğiz.'],
  },
  az: {
    daily: (n) => [`Günün 5 mahnısı #${n} 🎵`, 'Yeni mahnılar gəldi – bu gün nə qədər yaxşısan?'],
    streak: (k) => [`🔥 Ardıcıl ${k} gün`, 'Seriyanı qorumaq üçün gecə yarısından əvvəl bugünkü mahnıları oyna!'],
    welcome: () => ['Bildirişlər açıqdır 🔔', 'Günün mahnıları gələndə xəbər verəcəyik.'],
  },
}
const text = (lang, kind, n) => {
  const [title, body] = (TEXT[lang] ?? TEXT.en)[kind](n)
  return { title, body }
}

function setup(request) {
  const pub = process.env.VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  if (!pub || !priv) return false
  const subject = process.env.VAPID_SUBJECT || new URL(request.url).origin
  webpush.setVapidDetails(subject.startsWith('http') || subject.startsWith('mailto:') ? subject : `mailto:${subject}`, pub, priv)
  return true
}

/** Skickar till en prenumeration. Borttagna/utgångna (404/410) raderas. */
async function send(client, sub, payload) {
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 6 * 3600 })
    return true
  } catch (e) {
    if (e?.statusCode === 404 || e?.statusCode === 410) await client.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
    else console.error('push:', e?.statusCode, e?.body || e?.message)
    return false
  }
}
async function sendAll(client, jobs) {
  let ok = 0
  for (let i = 0; i < jobs.length; i += 50) {
    const res = await Promise.all(jobs.slice(i, i + 50).map(([sub, payload]) => send(client, sub, payload)))
    ok += res.filter(Boolean).length
  }
  const sent = jobs.map(([s]) => s.endpoint)
  if (sent.length) await client.from('push_subscriptions').update({ last_sent: new Date().toISOString() }).in('endpoint', sent)
  return ok
}

export async function GET(request) {
  const task = new URL(request.url).searchParams.get('task')
  if (!task) return json({ key: process.env.VAPID_PUBLIC_KEY ?? null })

  // Bara Vercel Cron (eller adminlösenordet, för att testa) får skicka utskick
  const auth = request.headers.get('authorization') ?? ''
  const cron = process.env.CRON_SECRET && sameSecret(auth, `Bearer ${process.env.CRON_SECRET}`)
  const admin = process.env.ADMIN_TOKEN && sameSecret(request.headers.get('x-admin-token') ?? '', process.env.ADMIN_TOKEN)
  if (!cron && !admin) return json({ error: 'unauthorized' }, 401)
  if (!setup(request)) return json({ error: 'VAPID-nycklarna saknas i Vercel' }, 503)
  const client = db()
  if (!client) return json({ error: 'not_configured' }, 503)

  const day = today()
  const subs = (await client.from('push_subscriptions').select('*').eq(task === 'streak' ? 'streak' : 'daily', true)).data ?? []
  const userIds = [...new Set(subs.map((s) => s.user_id).filter(Boolean))]
  // vilka dagar varje konto spelat (senaste två månaderna) – för sviten och för att inte störa den som redan spelat
  const played = new Map()
  if (userIds.length) {
    const rows = (await client.from('daily_results').select('user_id, day').in('user_id', userIds).gte('day', day - 60)).data ?? []
    for (const r of rows) {
      if (!played.has(r.user_id)) played.set(r.user_id, new Set())
      played.get(r.user_id).add(r.day)
    }
  }
  const has = (uid, d) => !!uid && !!played.get(uid)?.has(d)

  const jobs = []
  for (const sub of subs) {
    if (has(sub.user_id, day)) continue // har redan spelat i dag
    if (task === 'daily') {
      jobs.push([sub, { ...text(sub.lang, 'daily', day), url: '/?open=daily&ref=push', tag: `daily-${day}` }])
    } else if (task === 'streak') {
      let k = 0
      while (has(sub.user_id, day - 1 - k)) k++
      if (k >= 2) jobs.push([sub, { ...text(sub.lang, 'streak', k), url: '/?open=daily&ref=push', tag: `daily-${day}` }])
    }
  }
  const ok = await sendAll(client, jobs)
  return json({ task, day, subscribers: subs.length, sent: ok })
}

export async function POST(request) {
  const { client, user, error } = await session(request)
  if (error) return error
  let body
  try {
    body = await request.json()
  } catch {
    return json({ error: 'bad_json' }, 400)
  }
  if (body?.action === 'unsubscribe') {
    if (typeof body.endpoint === 'string') await client.from('push_subscriptions').delete().eq('endpoint', body.endpoint)
    return json({ ok: true })
  }
  if (body?.action !== 'subscribe') return json({ error: 'bad_action' }, 400)
  const s = body.subscription
  const endpoint = typeof s?.endpoint === 'string' && s.endpoint.startsWith('https://') ? s.endpoint.slice(0, 1000) : null
  const p256dh = typeof s?.keys?.p256dh === 'string' ? s.keys.p256dh.slice(0, 200) : null
  const authKey = typeof s?.keys?.auth === 'string' ? s.keys.auth.slice(0, 100) : null
  if (!endpoint || !p256dh || !authKey) return json({ error: 'bad_subscription' }, 400)
  const lang = ['sv', 'en', 'tr', 'az'].includes(body.lang) ? body.lang : 'en'
  const row = { endpoint, user_id: user.id, p256dh, auth: authKey, lang }
  const { error: e } = await client.from('push_subscriptions').upsert(row, { onConflict: 'endpoint' })
  if (e) return json({ error: e.message }, 500)
  // en bekräftelse direkt – då vet man att det fungerar
  if (setup(request)) await send(client, row, { ...text(lang, 'welcome'), url: '/', tag: 'welcome' })
  return json({ ok: true })
}
