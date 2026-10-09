import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  server: {
    port: 1420,
    strictPort: true,
    host: process.env.TAURI_DEV_HOST || '127.0.0.1',
    watch: { ignored: ['**/src-tauri/**'] },
  },
  plugins: [
    react(),
    VitePWA({
      disable: Boolean(process.env.TAURI_ENV_PLATFORM),
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icon.svg', 'apple-touch-icon-180x180.png', 'favicon.ico', 'pwa-64x64.png'],
      manifest: {
        id: './',
        name: 'Wealthflow',
        short_name: 'Wealthflow',
        description: 'A private savings and accumulation planner. Your plan stays on this device.',
        start_url: './',
        scope: './',
        display: 'standalone',
        theme_color: '#214c3b',
        background_color: '#f7f8f5',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        cacheId: 'wealthflow-app',
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false,
        globPatterns: ['**/*.{js,css,html}'],
        navigateFallback: 'index.html',
        navigateFallbackAllowlist: [/\/(?:index\.html)?$/],
        runtimeCaching: [],
      },
      devOptions: { enabled: false },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    restoreMocks: true,
    testTimeout: 15000,
    exclude: [...configDefaults.exclude, 'tests/e2e/**'],
  },
});
