import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { serializeBackup } from '../../src/storage/backup';
import { syntheticPlan } from '../fixtures';
import AxeBuilder from '@axe-core/playwright';

test('offline reload, local saves and backup round trip keep financial data on-device', async ({ page, context }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto('/');
  await page.getByRole('button', { name: 'Planning', exact: true }).click();
  const manifestResponse = await page.request.get('manifest.webmanifest');
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('./');
  expect(manifest.scope).toBe('./');
  for (const size of [192, 512]) {
    const icon = manifest.icons.find((entry: { sizes: string }) => entry.sizes === `${size}x${size}`);
    expect(icon).toBeTruthy();
    const response = await page.request.get(icon.src);
    expect(response.ok()).toBe(true);
    const png = await response.body();
    expect(png.readUInt32BE(16)).toBe(size);
    expect(png.readUInt32BE(20)).toBe(size);
  }
  expect(manifest.icons.some((entry: { purpose?: string }) => entry.purpose === 'maskable')).toBe(true);
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await expect(page.getByText(/Offline reopening ready in this browser/)).toBeVisible();
  const text = serializeBackup(syntheticPlan(), '2028-02-01T00:00:00.000Z');
  await page.getByLabel('Import plan JSON').setInputFiles({
    name: 'synthetic.json', mimeType: 'application/json', buffer: Buffer.from(text),
  });
  await page.getByRole('button', { name: 'Replace plan with backup' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Backup restored' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Planning' }).click();
  const results = page.getByRole('complementary', { name: 'Forecast results' });
  const before = await results.locator('dt').filter({ hasText: 'Destination balances at end' })
    .evaluate((element) => element.nextElementSibling?.textContent);
  await context.setOffline(true);
  await page.reload();
  await expect(results.getByRole('heading', { name: 'Forecast results' })).toBeVisible();
  expect(await results.locator('dt').filter({ hasText: 'Destination balances at end' })
    .evaluate((element) => element.nextElementSibling?.textContent)).toBe(before);
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await expect(page.getByText(/Offline.*Offline reopening ready/)).toBeVisible();
  await page.getByText('Plan details & confidence settings').click();
  await page.getByLabel('Plan name', { exact: true }).fill('Synthetic offline edit');
  await page.getByRole('button', { name: 'Save plan settings' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plan settings saved' })).toBeVisible();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export plan JSON' }).click();
  const download = await downloading;
  const file = await download.path();
  if (!file) throw new Error('The synthetic backup was not downloaded.');
  const exported = JSON.parse(await readFile(file, 'utf8'));
  expect(exported.plan.displayName).toBe('Synthetic offline edit');
  expect(exported.plan.accounts[1].startingHoldings[0].units).toBe('1.123456789012');
  await page.getByLabel('Import plan JSON').setInputFiles({
    name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}'),
  });
  await expect(page.getByRole('alert')).toContainText('not a supported Wealthflow backup');
  await page.getByLabel('Import plan JSON').setInputFiles(file);
  await page.getByRole('button', { name: 'Replace plan with backup' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Backup restored' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await page.getByText('Plan details & confidence settings').click();
  await expect(page.getByLabel('Plan name', { exact: true })).toHaveValue('Synthetic offline edit');
  const cache = await page.evaluate(async () => {
    const names = await caches.keys();
    const urls: string[] = [];
    for (const name of names) {
      const entries = await (await caches.open(name)).keys();
      urls.push(...entries.map((entry) => entry.url));
    }
    return { names, urls };
  });
  expect(cache.names.every((name) => name.startsWith('wealthflow-app'))).toBe(true);
  expect(cache.urls.every((url) => /\.(js|css|html|svg|png|ico|webmanifest)(\?|$)/.test(url))).toBe(true);
  expect(cache.urls.some((url) => url.includes('synthetic') || url.includes('backup'))).toBe(false);
  expect(requests.filter((url) => /^https?:/.test(url) && !url.startsWith('http://127.0.0.1:4285'))).toEqual([]);
});

test('a stale second tab cannot overwrite a newer saved plan', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Planning', exact: true }).click();
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await page.getByText('Plan details & confidence settings').click();
  const second = await context.newPage();
  await second.goto('/');
  await second.getByRole('button', { name: 'Planning', exact: true }).click();
  await second.getByRole('button', { name: 'Backup & settings' }).click();
  await second.getByText('Plan details & confidence settings').click();
  await page.getByLabel('Plan name', { exact: true }).fill('Synthetic first-tab save');
  await page.getByRole('button', { name: 'Save plan settings' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plan settings saved' })).toBeVisible();
  await second.getByLabel('Plan name', { exact: true }).fill('Synthetic stale-tab save');
  await second.getByRole('button', { name: 'Save plan settings' }).click();
  await expect(second.getByRole('alert')).toContainText('Another tab changed');
  second.on('dialog', (dialog) => dialog.accept());
  await second.reload();
  await second.getByRole('button', { name: 'Backup & settings' }).click();
  await second.getByText('Plan details & confidence settings').click();
  await expect(second.getByLabel('Plan name', { exact: true })).toHaveValue('Synthetic first-tab save');
});

test('app updates wait for confirmation and do not reload another tab with a draft', async ({ page, context }) => {
  const workerPath = join(process.cwd(), 'dist', 'sw.js');
  const original = await readFile(workerPath, 'utf8');
  try {
    await page.goto('/');
    await page.getByRole('button', { name: 'Planning', exact: true }).click();
    await page.getByRole('button', { name: 'Backup & settings' }).click();
    await expect(page.getByText(/Offline reopening ready in this browser/)).toBeVisible();
    await page.reload();
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');
    await page.getByRole('button', { name: 'Backup & settings' }).click();
    await page.getByText('Plan details & confidence settings').click();
    await page.getByLabel('Plan name', { exact: true }).fill('Synthetic retained update draft');
    await writeFile(workerPath, `${original}\n// Synthetic update test.\n`);
    await page.getByRole('button', { name: 'Check for app update' }).click();
    await expect(page.getByRole('button', { name: 'Review app update' })).toBeDisabled();
    const second = await context.newPage();
    await second.goto('/');
    await second.getByRole('button', { name: 'Planning', exact: true }).click();
    await second.getByRole('button', { name: 'Backup & settings' }).click();
    await expect(second.getByRole('button', { name: 'Review app update' })).toBeEnabled();
    await second.getByRole('button', { name: 'Review app update' }).click();
    await second.getByRole('button', { name: 'Confirm update & reload' }).click();
    await expect(second.getByRole('heading', { name: 'Your plan' })).toBeVisible();
    await expect(page.getByLabel('Plan name', { exact: true })).toHaveValue('Synthetic retained update draft');
    await page.getByRole('button', { name: 'Discard settings changes' }).click();
    await expect(page.getByRole('button', { name: 'Review app update' })).toBeEnabled();
  } finally { await writeFile(workerPath, original); }
});

test('critical desktop and mobile workspace controls meet automated accessibility checks', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Planning', exact: true }).click();
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  const text = serializeBackup(syntheticPlan(), '2028-02-01T00:00:00.000Z');
  await page.getByLabel('Import plan JSON').setInputFiles({
    name: 'synthetic.json', mimeType: 'application/json', buffer: Buffer.from(text),
  });
  await page.getByRole('button', { name: 'Replace plan with backup' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Backup restored' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Planning' }).click();
  await page.setViewportSize({ width: 360, height: 800 });
  const mobile = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(mobile.violations).toEqual([]);
  await page.getByRole('tab', { name: 'Income', exact: true }).click();
  await page.getByRole('button', { name: 'Edit income Income' }).click();
  const form = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(form.violations).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 900 });
  const desktop = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(desktop.violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});
