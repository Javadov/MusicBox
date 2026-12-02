import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

// Appens version: commit på Vercel, annars byggtid. Värden och gästerna jämför den i rummet.
const APP_VERSION = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? `dev-${Date.now().toString(36)}`

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  // Två sidor: spelet och den dolda adminpanelen (/admin.html)
  build: { rollupOptions: { input: { main: 'index.html', admin: 'admin.html' } } },
  // VITE_* lokalt, NEXT_PUBLIC_* från Vercels Supabase-integration.
  // Bara publika prefix – SUPABASE_SECRET_KEY når aldrig webbläsaren.
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  server: {
    // Lokalt: samma /api/itunes som Vercel-funktionen (api/itunes.js) ger i produktion.
    // Egen user-agent – annars skickar iTunes iPhone-anrop vidare till musics://
    proxy: {
      '/api/itunes': {
        target: 'https://itunes.apple.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/itunes/, '/search') + '&media=music&entity=song&limit=15',
        headers: { 'user-agent': 'Panoram/1.0' },
      },
    },
  },
  plugins: [
    vue(),
    VitePWA({
      // App.vue bestämmer när den nya versionen tas i bruk (aldrig mitt i ett spel)
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Panoram',
        short_name: 'Panoram',
        description: 'Lyssna 10 sekunder och gissa vilket år låten kom ut.',
        lang: 'sv',
        theme_color: '#15112b',
        background_color: '#15112b',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Ljudklipp och API-anrop ska aldrig cachas av service workern
        navigateFallbackDenylist: [/^\/api/, /^\/admin/],
        // notiser: tar emot push och öppnar appen när man trycker (public/push-sw.js)
        importScripts: ['push-sw.js'],
      },
    }),
  ],
})
