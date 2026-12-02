// Notiser (laddas in i service workern av vite-plugin-pwa via importScripts).
// Servern skickar { title, body, url, tag } – vi visar notisen och öppnar appen när man trycker.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Panoram', {
      body: data.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag || 'panoram',
      renotify: false,
      data: { url: data.url || '/' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      // appen är redan öppen → visa den och skicka med vart den ska
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin) {
          await w.focus()
          w.postMessage({ type: 'open', url })
          return
        }
      }
      await self.clients.openWindow(url)
    })(),
  )
})
