import { expect, test } from '@playwright/test';
import { readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { serializeBackup } from '../../src/storage/backup';
import { syntheticPlan } from '../fixtures';
import { defaultCategories } from '../../src/domain/ledger';
import AxeBuilder from '@axe-core/playwright';

test('settings show the actual version, source revision and offline status', async ({ page }) => {
  const revision = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).trim();
  const { version }: { version: string } = JSON.parse(await readFile(join(process.cwd(), 'package.json'), 'utf8'));
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  const info = page.getByRole('heading', { name: 'Application information' }).locator('..');
  await expect(info.getByText('Version', { exact: true }).locator('..')).toContainText(version);
  await expect(info.getByText('Build', { exact: true }).locator('..')).toContainText(revision);
  await expect(info.getByText('Offline status', { exact: true }).locator('..')).toContainText('Ready');
  await expect(info.getByText('Storage', { exact: true }).locator('..')).not.toContainText('Checking');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});

test('isolated browser profiles do not share ledger data or send entry details in requests', async ({ browser }) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  try {
    const page = await first.newPage();
    const requests: string[] = [];
    page.on('request', (request) => requests.push(`${request.method()} ${request.url()} ${request.postData() ?? ''}`));
    await page.goto('http://127.0.0.1:4285/app/');
    await page.getByLabel('Amount (USD)').fill('27.31');
    await page.getByLabel('Description (optional)').fill('Synthetic private entry');
    await page.getByRole('button', { name: 'Save entry' }).click();
    await expect(page.getByText('Synthetic private entry')).toBeVisible();
    const other = await second.newPage();
    await other.goto('http://127.0.0.1:4285/app/');
    await expect(other.getByText('Synthetic private entry')).toHaveCount(0);
    expect(requests.some((request) => /Synthetic private entry|27\.31/.test(request))).toBe(false);
  } finally {
    await first.close();
    await second.close();
  }
});

test('imports and exports a browser backup larger than the former 5 MiB limit', async ({ page }, testInfo) => {
  test.setTimeout(300000);
  const large = process.env.WEALTHFLOW_LARGE_BACKUP === '1';
  const count = large ? 100000 : 16000;
  const timestamp = '2027-01-15T12:00:00.000Z';
  const tags = large ? Array.from({ length: 3 }, (_, index) => ({
    id: `synthetic-tag-${index}`.padEnd(100, 't'), name: `Synthetic tag ${index}`, kind: 'general', archived: false,
  })) : [];
  const tagIds = tags.map((tag) => tag.id);
  const entryId = (index: number) => large ? `synthetic-${index}`.padEnd(100, 'i') : `synthetic-${index}`;
  const transactions = Array.from({ length: count }, (_, index) => ({
    id: entryId(index),
    localDate: '2001-01-15',
    type: 'expense',
    amount: '12.25',
    categoryId: 'default-expense-2',
    tagIds,
    revision: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
    note: `Synthetic ${'x'.repeat(190)}`,
    ...(large ? {
      accountId: 'a'.repeat(100),
      splitGroupId: 's'.repeat(100),
      occurrenceId: JSON.stringify([`synthetic-${index}`.padEnd(65, 'o'), '2001-01-15']),
    } : {}),
  }));
  const text = JSON.stringify({
    format: 'wealthflow-backup',
    backupVersion: 2,
    exportedAt: timestamp,
    calculationVersion: 'forecast-1',
    includedSections: ['ledger'],
    ledger: { categories: defaultCategories, tags, transactions, preferences: [] },
  });
  const minimum = (large ? 100 : 5) * 1024 * 1024;
  expect(Buffer.byteLength(text)).toBeGreaterThan(minimum);
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  const file = testInfo.outputPath('synthetic-large.json');
  await writeFile(file, text);
  try {
    await page.getByLabel('Import ledger, combined or plan JSON').setInputFiles(file);
    await expect(page.getByText(`Ledger · ${count} transactions`, { exact: false })).toBeVisible({ timeout: 120000 });
  } finally { await unlink(file); }
  await page.getByRole('button', { name: 'Replace listed data' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Backup restored after explicit confirmation' })).toBeVisible({ timeout: 120000 });
  const downloading = page.waitForEvent('download', { timeout: 120000 });
  await page.getByRole('button', { name: 'Export ledger JSON' }).click();
  const path = await (await downloading).path();
  if (!path) throw new Error('The synthetic backup was not downloaded.');
  expect((await stat(path)).size).toBeGreaterThan(minimum);
  const exported = JSON.parse(await readFile(path, 'utf8')) as { ledger: { transactions: { id: string }[] } };
  expect(exported.ledger.transactions).toHaveLength(count);
  expect(exported.ledger.transactions.some((entry) => entry.id === entryId(count - 1))).toBe(true);
});

test('offline reload, local saves and backup round trip keep financial data on-device', async ({ page, context }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
  const manifestResponse = await page.request.get('/app/manifest.webmanifest');
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('./');
  expect(manifest.scope).toBe('./');
  for (const size of [192, 512]) {
    const icon = manifest.icons.find((entry: { sizes: string }) => entry.sizes === `${size}x${size}`);
    expect(icon).toBeTruthy();
    const response = await page.request.get(`/app/${icon.src}`);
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
  await page.getByRole('button', { name: 'Back to Savings Plan' }).click();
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
  await expect(page.getByText(/Last browser download requested:.*\(plan\)/)).toBeVisible();
  await expect(page.getByText(/Browsers cannot confirm a download was saved/)).toBeVisible();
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
  await expect(page.getByText(/Last browser download requested:.*\(plan\)/)).toBeVisible();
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
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await page.getByText('Plan details & confidence settings').click();
  const second = await context.newPage();
  await second.goto('/app/');
  await second.getByRole('button', { name: 'Savings Plan', exact: true }).click();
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
  const workerPath = join(process.cwd(), 'dist', 'app', 'sw.js');
  const original = await readFile(workerPath, 'utf8');
  try {
    await page.goto('/app/');
    await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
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
    await second.goto('/app/');
    await second.getByRole('button', { name: 'Savings Plan', exact: true }).click();
    await second.getByRole('button', { name: 'Backup & settings' }).click();
    await expect(second.getByRole('button', { name: 'Review app update' })).toBeEnabled();
    await second.getByRole('button', { name: 'Review app update' }).click();
    await second.getByRole('button', { name: 'Confirm update & reload' }).click();
    await expect(second.getByRole('heading', { name: 'Your savings plan' })).toBeVisible();
    await expect(page.getByLabel('Plan name', { exact: true })).toHaveValue('Synthetic retained update draft');
    await page.getByRole('button', { name: 'Discard settings changes' }).click();
    await expect(page.getByRole('button', { name: 'Review app update' })).toBeEnabled();
  } finally { await writeFile(workerPath, original); }
});

test('critical desktop and mobile workspace controls meet automated accessibility checks', async ({ page }) => {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  const text = serializeBackup(syntheticPlan(), '2028-02-01T00:00:00.000Z');
  await page.getByLabel('Import plan JSON').setInputFiles({
    name: 'synthetic.json', mimeType: 'application/json', buffer: Buffer.from(text),
  });
  await page.getByRole('button', { name: 'Replace plan with backup' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Backup restored' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Savings Plan' }).click();
  await page.setViewportSize({ width: 360, height: 800 });
  const mobile = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(mobile.violations).toEqual([]);
  await page.getByRole('tab', { name: 'Income Sources', exact: true }).click();
  await page.getByRole('button', { name: 'Edit income Income' }).click();
  const form = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(form.violations).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 900 });
  const desktop = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(desktop.violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});
