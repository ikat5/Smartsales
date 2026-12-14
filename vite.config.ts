import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true, quoteStyle: 'single' }),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'SmartSales BD',
        short_name: 'SmartSales',
        description: 'Territory, target and production planning for FMCG teams in Bangladesh',
        theme_color: '#0f766e',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}', 'locales/**/*.json'],
        // Maps, charts and mocks are large and not needed to start; maps and charts are saved on first use below.
        globIgnores: [
          'mockServiceWorker.js',
          'assets/browser-*.js',
          'assets/{MapCanvas,maplibre-gl-worker,EChart,pbf,TerritoryMap,webgl}-*',
          'assets/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2',
        ],
        navigateFallbackDenylist: [/\/api\//, /^\/tiles\//],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/.+\.(?:js|css|json|woff2)$/,
            handler: 'CacheFirst',
            options: { cacheName: 'assets', expiration: { maxEntries: 60 } },
          },
          {
            // Never kept: sign-in, job progress, and exported files, which can hold personal data.
            urlPattern: /^https?:\/\/.+\/api\/v1\/(?!auth|jobs|exports|audit)/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api',
              networkTimeoutSeconds: 10,
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 200, maxAgeSeconds: 24 * 60 * 60 },
              plugins: [
                {
                  cacheWillUpdate: async ({ response }) => {
                    if (response.status !== 200) return null
                    const headers = new Headers(response.headers)
                    headers.set('X-Saved-At', new Date().toISOString())
                    return new Response(await response.clone().blob(), { headers })
                  },
                },
              ],
            },
          },
        ],
      },
    }),
  ],
  // Same origin as the app, so the refresh cookie (path /api/v1/auth) works without CORS.
  server: { proxy: { '/api': 'http://localhost:8000' } },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  worker: { format: 'es' },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    environment: 'jsdom',
    environmentOptions: { jsdom: { url: 'http://localhost/' } },
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
})
