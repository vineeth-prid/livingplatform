import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // The manifest is per community (nginx reads the living_c cookie), and
      // manifest requests only carry cookies with crossorigin="use-credentials".
      useCredentials: true,
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        // `id` pins the app identity — without it a start_url change makes the
        // browser treat this as a different app and the install is orphaned.
        id: '/',
        name: 'Living — Resident',
        short_name: 'Living',
        description: 'Life Happens Here. Your community, in one calm app.',
        theme_color: '#0a0f1e',
        background_color: '#0a0f1e',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        lang: 'en',
        categories: ['lifestyle', 'productivity'],
        icons: [
          // Chrome requires a raster icon ≥192px to consider the app
          // installable; the SVG alone is not enough. Keep both — the SVG is
          // the crisp favicon, the PNGs satisfy install criteria + splash.
          { src: 'pwa-192x192.png?v=3', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512x512.png?v=3', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'pwa-maskable-512x512.png?v=3', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg?v=3', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
        shortcuts: [
          { name: 'Pay maintenance', url: '/maintenance', description: 'View and pay your dues' },
          { name: 'Invite a visitor', url: '/visitors', description: 'Create a gate pass' },
        ],
      },
      workbox: {
        // App shell + assets precached; API calls stay network-first via Query.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        // Web Push handlers (Gate Management). Imported into the generated
        // worker rather than switching to injectManifest, so the precaching
        // behaviour above is untouched. `push-sw.js` ships from public/.
        importScripts: ['push-sw.js'],
        // The worker imports push-sw.js directly, so precaching it as a page
        // asset would only download the same file twice.
        globIgnores: ['push-sw.js'],
      },
      devOptions: {
        // Lets the install prompt and service worker be exercised in `vite dev`.
        enabled: true,
        type: 'module',
      },
    }),
  ],
  server: { port: 5174 },
  // Screens are lazy routes (still all precached for offline use). Libraries
  // that rarely change get their own files, so a deploy re-downloads only the
  // app's own code and a phone keeps React & co. cached.
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          router: ['@tanstack/react-router'],
          query: ['@tanstack/react-query'],
          motion: ['framer-motion'],
        },
      },
    },
  },
});
