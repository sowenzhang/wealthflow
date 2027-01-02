import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';
import { cpSync, createReadStream, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { Connect } from 'vite';

const packageMetadata: { version: string } = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));

let buildRevision = 'Unavailable';
try {
  const revision = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const modified = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  buildRevision = `${revision}${modified ? ' (uncommitted changes)' : ''}`;
} catch {
  console.warn('Build revision unavailable: Git metadata could not be read.');
}

const publicFiles: Record<string, [string, string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/privacy/': ['privacy/index.html', 'text/html; charset=utf-8'],
  '/manual-expense-tracker/': ['manual-expense-tracker/index.html', 'text/html; charset=utf-8'],
  '/site.css': ['site.css', 'text/css; charset=utf-8'],
  '/site.js': ['site.js', 'application/javascript; charset=utf-8'],
  '/demo-bookkeeping.png': ['demo-bookkeeping.png', 'image/png'],
  '/demo-planning.png': ['demo-planning.png', 'image/png'],
  '/demo-flow.png': ['demo-flow.png', 'image/png'],
  '/sitemap.xml': ['sitemap.xml', 'application/xml; charset=utf-8'],
  '/robots.txt': ['robots.txt', 'text/plain; charset=utf-8'],
  '/icon.svg': ['../public/icon.svg', 'image/svg+xml'],
  '/sw.js': ['sw.js', 'application/javascript; charset=utf-8'],
};

const publicSiteMiddleware: Connect.NextHandleFunction = (request, response, next) => {
  const path = request.url?.split('?')[0] ?? '';
  const file = publicFiles[path];
  if (!file || (request.method !== 'GET' && request.method !== 'HEAD')) { next(); return; }
  response.setHeader('Content-Type', file[1]);
  if (request.method === 'HEAD') { response.end(); return; }
  const stream = createReadStream(resolve('site', file[0]));
  stream.on('error', (error) => { response.statusCode = 500; response.end(String(error)); });
  stream.pipe(response);
};

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(packageMetadata.version),
    __BUILD_REVISION__: JSON.stringify(buildRevision),
  },
  base: '/app/',
  server: {
    port: 1420,
    strictPort: true,
    host: '127.0.0.1',
  },
  build: { outDir: 'dist/app' },
  plugins: [
    react(),
    {
      name: 'public-site',
      configureServer(server) {
        server.middlewares.use(publicSiteMiddleware);
      },
      closeBundle() {
        cpSync('site', 'dist', { recursive: true });
        cpSync('public/icon.svg', 'dist/icon.svg');
      },
    },
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icon.svg', 'apple-touch-icon-180x180.png', 'favicon.ico', 'pwa-64x64.png'],
      manifest: {
        id: './',
        name: 'Wealthflow',
        short_name: 'Wealthflow',
        description: 'Manual household records and savings projections stored on this device.',
        start_url: './',
        scope: './',
        display: 'standalone',
        theme_color: '#2549bd',
        background_color: '#faf9f6',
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
        navigateFallbackAllowlist: [/^\/app\/(?:index\.html)?(?:\?(?:install=1|workspace=bookkeeping))?$/],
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
