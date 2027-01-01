import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

test('development serves the landing page and app at their public paths', async () => {
  const server = spawn(process.execPath, [join('node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', '4492', '--strictPort'], { stdio: 'ignore' });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      try { if ((await fetch('http://127.0.0.1:4492/')).ok) { ready = true; break; } } catch { /* wait for Vite */ }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    expect(ready).toBe(true);
    expect(await (await fetch('http://127.0.0.1:4492/')).text()).toContain('Know where your money went');
    expect(await (await fetch('http://127.0.0.1:4492/privacy/')).text()).toContain('Privacy and recovery');
    expect(await (await fetch('http://127.0.0.1:4492/app/')).text()).toContain('id="root"');
    expect((await fetch('http://127.0.0.1:4492/site.css')).headers.get('content-type')).toContain('text/css');
  } finally {
    server.kill();
  }
});

test('public pages are indexable and lead to the private app', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Know where your money went/ })).toBeVisible();
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://wealthflow.minibreaks.io/');
  await expect(page.locator('meta[name=robots]')).toHaveCount(0);
  await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
  await expect(page.locator('link[rel=manifest]')).toHaveAttribute('href', '/app/manifest.webmanifest');
  const structured = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
  expect(structured).toMatchObject({ '@type': 'SoftwareApplication', name: 'Wealthflow', applicationCategory: 'FinanceApplication' });
  expect(structured.featureList).toContain('User-exported JSON backup and restore');
  await expect(page.getByRole('heading', { name: 'Does Wealthflow connect to my bank?' })).toBeVisible();
  for (const image of await page.locator('main img[src]').all()) {
    const source = await image.getAttribute('src');
    expect(source).toBeTruthy();
    expect((await page.request.get(source!)).ok()).toBe(true);
  }
  await expect(page.locator('footer')).toHaveCSS('text-align', 'center');
  await expect(page.locator('#install').getByRole('link', { name: /privacy/i })).toHaveCount(0);
  await expect(page.locator('footer').getByRole('link', { name: 'Privacy & recovery' })).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(accessibility.violations).toEqual([]);
  await page.getByRole('link', { name: 'Privacy & recovery' }).first().click();
  await expect(page.getByRole('heading', { name: 'Privacy and recovery' })).toBeVisible();
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://wealthflow.minibreaks.io/privacy/');
  await page.getByRole('link', { name: 'Start bookkeeping' }).first().click();
  await expect(page).toHaveURL(/\/app\/$/);
  await expect(page.getByRole('heading', { name: 'Bookkeeping' })).toBeVisible();
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex,nofollow');
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await expect(page.getByText(/Offline reopening ready/)).toBeVisible();
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.scope);
  expect(scope).toBe('http://127.0.0.1:4285/app/');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Know where your money went/ })).toBeVisible();
  const sitemap = await (await page.request.get('/sitemap.xml')).text();
  expect(sitemap).toContain('https://wealthflow.minibreaks.io/privacy/');
  expect(sitemap).not.toContain('https://wealthflow.minibreaks.io/app/');
  const robots = await (await page.request.get('/robots.txt')).text();
  expect(robots).toContain('Allow: /');
  expect(robots).not.toContain('Disallow: /app/');
});

test('the demo previews surround the hero and open a centered, keyboard-accessible viewer', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('DEMO ONLY · SYNTHETIC DATA').first()).toBeVisible();
  await expect(page.getByText('Select a preview to enlarge it. These are screenshots, not live controls.')).toBeVisible();
  const bookkeeping = page.getByRole('link', { name: 'Enlarge Bookkeeping preview' });
  await expect(page.getByRole('figure', { name: 'Savings Plan preview' })).toBeVisible();
  await expect(page.getByRole('figure', { name: 'Wealth Flow preview' })).toBeVisible();
  await bookkeeping.click();
  const viewer = page.getByRole('dialog');
  await expect(viewer).toBeVisible();
  await expect(page.locator('body')).toHaveCSS('position', 'static');
  await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');
  expect((await page.locator('body').boundingBox())!.width).toBeGreaterThan(1000);
  await expect(viewer.getByRole('heading', { name: 'Bookkeeping' })).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Close preview' })).toBeFocused();
  const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(accessibility.violations).toEqual([]);
  await viewer.getByRole('button', { name: 'Next preview' }).click();
  await expect(viewer.getByRole('heading', { name: 'Savings Plan' })).toBeVisible();
  await expect(viewer.getByText('2 / 3')).toBeVisible();
  await expect.poll(() => viewer.locator('img').evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
  await viewer.getByRole('button', { name: 'Zoom in' }).click();
  await expect(viewer.getByRole('button', { name: 'Zoom out' })).toHaveAttribute('aria-pressed', 'true');
  const area = viewer.getByRole('region', { name: 'Screenshot; scroll to inspect when zoomed' });
  await area.focus();
  const beforeRight = await area.evaluate((element) => element.scrollLeft);
  await area.press('ArrowRight');
  await expect.poll(() => area.evaluate((element) => element.scrollLeft)).toBeGreaterThan(beforeRight);
  await expect(viewer.getByRole('heading', { name: 'Savings Plan' })).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Zoom out' })).toHaveAttribute('aria-pressed', 'true');
  await viewer.getByRole('button', { name: 'Zoom out' }).click();
  await expect(viewer.getByRole('button', { name: 'Zoom in' })).toHaveAttribute('aria-pressed', 'false');
  await viewer.getByRole('button', { name: 'Next preview' }).press('ArrowRight');
  await expect(viewer.getByRole('heading', { name: 'Wealth Flow' })).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.getByRole('figure', { name: 'Wealth Flow preview' })).toHaveCSS('transition-duration', '0s');
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
  await expect(bookkeeping).toBeFocused();
  await page.setViewportSize({ width: 320, height: 800 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

test('all demo screenshots and installation guidance remain available without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:4285/');
    await expect(page.getByRole('figure', { name: 'Bookkeeping preview' })).toBeVisible();
    await expect(page.getByRole('figure', { name: 'Savings Plan preview' })).toBeVisible();
    await expect(page.getByRole('figure', { name: 'Wealth Flow preview' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Enlarge Bookkeeping preview' })).toHaveAttribute('href', '/demo-bookkeeping.png');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Install for offline use' })).toHaveAttribute('href', '/app/?install=1');
  } finally { await context.close(); }
});

test('the app and privacy page offer explicit links back to the website', async ({ page }) => {
  await page.goto('/privacy/');
  await expect(page.getByRole('link', { name: 'Back to website' }).first()).toHaveAttribute('href', '/');
  await page.getByRole('link', { name: 'Back to website' }).first().click();
  await expect(page.getByRole('heading', { name: /Know where your money went/ })).toBeVisible();
  await page.goto('/app/');
  await expect(page.getByRole('link', { name: 'Wealthflow home' })).toHaveAttribute('href', '/');
  await expect(page.getByRole('link', { name: 'Back to website' })).toHaveAttribute('href', '/');
  await page.getByRole('link', { name: 'Back to website' }).click();
  await expect(page.getByRole('heading', { name: /Know where your money went/ })).toBeVisible();
});

test('the homepage installation action opens focused in-app guidance when no browser prompt exists', async ({ page }) => {
  await page.addInitScript(() => window.addEventListener('beforeinstallprompt', (event) => event.stopImmediatePropagation(), true));
  await page.goto('/');
  await page.getByRole('link', { name: 'Install for offline use' }).click();
  await expect(page).toHaveURL(/\/app\/\?install=1$/);
  await expect(page.getByRole('heading', { name: 'Offline & installation' })).toBeFocused();
  await expect(page.getByText(/Offline reopening ready/)).toBeVisible();
  await expect(page.locator('footer')).toHaveCSS('text-align', 'center');
});

test('the homepage uses the browser install prompt when offered', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.defineProperties(event, {
      prompt: { value: () => { document.documentElement.dataset.promptCalled = 'true'; return Promise.resolve(); } },
      userChoice: { value: Promise.resolve({ outcome: 'dismissed' }) },
    });
    window.dispatchEvent(event);
  });
  await page.getByRole('link', { name: 'Install for offline use' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-prompt-called', 'true');
  await expect(page).toHaveURL('http://127.0.0.1:4285/');
});

test('an accepted homepage installation opens the app and prepares it for offline launch', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.defineProperties(event, {
      prompt: { value: () => Promise.resolve() },
      userChoice: { value: Promise.resolve({ outcome: 'accepted' }) },
    });
    window.dispatchEvent(event);
  });
  await page.getByRole('link', { name: 'Install for offline use' }).click();
  await expect(page).toHaveURL(/\/app\/\?install=1$/);
  await expect(page.getByText(/Offline reopening ready/)).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Offline & installation' })).toBeVisible();
  await expect(page.getByText(/Offline.*Offline reopening ready/)).toBeVisible();
});

test('Chromium reports the homepage and app as installable', async ({ page }) => {
  await page.goto('/');
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration('/'))?.active?.state)).toBe('activated');
  const session = await page.context().newCDPSession(page);
  await session.send('Page.enable');
  expect(await session.send('Page.getInstallabilityErrors')).toEqual({ installabilityErrors: [] });
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await expect(page.getByText(/Offline reopening ready/)).toBeVisible();
  expect(await session.send('Page.getInstallabilityErrors')).toEqual({ installabilityErrors: [] });
});

test('a confirmed legacy root worker update retains same-origin records', async ({ page }) => {
  const workerPath = join(process.cwd(), 'dist', 'sw.js');
  const bridge = await readFile(workerPath, 'utf8');
  try {
    await page.goto('/app/');
    await page.getByLabel('Amount (USD)').fill('12.25');
    await page.getByLabel('Description (optional)').fill('Synthetic migration record');
    await page.getByRole('button', { name: 'Save entry' }).click();
    await expect(page.getByText('Synthetic migration record')).toBeVisible();
    await page.getByRole('button', { name: 'Backup & settings' }).click();
    await expect(page.getByText(/Offline reopening ready/)).toBeVisible();
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration('/app/'))?.unregister(); });
    await writeFile(workerPath, `self.addEventListener('fetch', e => {
      if (e.request.mode === 'navigate') e.respondWith(new Response('<h1>Legacy app</h1>', {headers: {'Content-Type': 'text/html'}}));
    });`);
    await page.goto('/');
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await new Promise<void>((resolve) => {
        if (registration.active) resolve();
        else registration.installing?.addEventListener('statechange', () => {
          if (registration.active) resolve();
        });
      });
    });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Legacy app' })).toBeVisible();
    await writeFile(workerPath, bridge);
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration('/'))?.update(); });
    await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration('/'))?.waiting))).toBe(true);
    await page.evaluate(async () => {
      const changed = new Promise<void>((resolve) => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }));
      (await navigator.serviceWorker.getRegistration('/'))?.waiting?.postMessage({ type: 'SKIP_WAITING' });
      await changed;
    });
    await page.goto('/app/');
    await expect(page.getByText('Synthetic migration record')).toBeVisible();
  } finally {
    await writeFile(workerPath, bridge);
  }
});
