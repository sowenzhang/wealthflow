import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.\\tests\\e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: 'http://127.0.0.1:4285',
    browserName: 'chromium',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node .\\node_modules\\vite\\bin\\vite.js preview --host 127.0.0.1 --port 4285 --strictPort --outDir dist --base /',
    url: 'http://127.0.0.1:4285',
    reuseExistingServer: false,
  },
});
