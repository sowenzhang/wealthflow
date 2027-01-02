import { expect, test } from '@playwright/test';
import { cp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { build, type PluginOption } from 'vite';
import config from '../../vite.config';
import { defaultCategories } from '../../src/domain/ledger';
import { serializeBackupV2 } from '../../src/storage/backup';
import { syntheticPlan } from '../fixtures';

test('upgrades between two builds and restores a combined backup offline', async ({ context, page }, testInfo) => {
  test.setTimeout(180000);
  const first = testInfo.outputPath('release-a');
  const second = testInfo.outputPath('release-b');
  try {
  await cp(resolve('dist', 'app'), join(first, 'app'), { recursive: true });

  const plugins = (config.plugins ?? []).filter((plugin: PluginOption) =>
    !plugin || Array.isArray(plugin) || typeof plugin !== 'object' || !('name' in plugin) || plugin.name !== 'public-site');
  await build({
    ...config,
    configFile: false,
    logLevel: 'error',
    plugins: [...plugins, {
      name: 'synthetic-release-marker',
      renderChunk(code, chunk) {
        return chunk.isEntry ? { code: `${code}\n;globalThis.__wealthflowTestRelease="B";`, map: null } : null;
      },
    }],
    build: { ...config.build, outDir: join(second, 'app'), emptyOutDir: true },
  });
  const firstHtml = await readFile(join(first, 'app', 'index.html'), 'utf8');
  const secondHtml = await readFile(join(second, 'app', 'index.html'), 'utf8');
  expect(secondHtml).not.toBe(firstHtml);

  let release = first;
  const mime: Record<string, string> = {
    '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  };
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
    const relative = pathname === '/app/' ? 'app/index.html' : pathname.replace(/^\/+/, '');
    const path = resolve(release, relative);
    if (!path.startsWith(`${resolve(release)}${sep}`)) { response.writeHead(400).end(); return; }
    // Keep old hashed assets available to clients still running the first release.
    void readFile(path).catch(() => readFile(resolve(first, relative))).then((content) => {
      response.writeHead(200, { 'Content-Type': mime[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      response.end(content);
    }, () => response.writeHead(404).end());
  });
  const timestamp = '2027-01-15T12:00:00.000Z';
  const backup = serializeBackupV2({
    plan: syntheticPlan(),
    ledger: {
      categories: defaultCategories,
      tags: [{ id: 'trip-fixture', name: 'Synthetic trip', kind: 'trip', archived: false }],
      transactions: [
        { id: 'expense-fixture', localDate: '2027-01-15', type: 'expense', amount: '12.25', categoryId: 'default-expense-2', tagIds: ['trip-fixture'], note: 'Synthetic expense', revision: 1, createdAt: timestamp, updatedAt: timestamp },
        { id: 'income-fixture', localDate: '2027-01-15', type: 'income', amount: '100.00', categoryId: 'default-income-1', tagIds: [], note: 'Synthetic income', revision: 1, createdAt: timestamp, updatedAt: timestamp },
      ],
      preferences: [],
    },
  }, timestamp);
  const replacementBackup = serializeBackupV2({
    plan: { ...syntheticPlan(), displayName: 'Replacement synthetic plan' },
    ledger: {
      categories: defaultCategories,
      tags: [{ id: 'replacement-tag', name: 'Replacement synthetic tag', kind: 'general', archived: false }],
      transactions: [
        { id: 'replacement-expense', localDate: '2027-01-15', type: 'expense', amount: '7.89', categoryId: 'default-expense-1', tagIds: ['replacement-tag'], note: 'Replacement synthetic expense', revision: 1, createdAt: timestamp, updatedAt: timestamp },
      ],
      preferences: [],
    },
  }, timestamp);

  try {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Upgrade test server did not start.');
    const url = `http://127.0.0.1:${address.port}/app/`;
    await page.goto(url);
    await page.getByRole('button', { name: 'Backup & settings' }).click();
    await expect(page.getByText(/Offline reopening ready/)).toBeVisible();
    await page.getByLabel('Import ledger, combined or plan JSON').setInputFiles({
      name: 'synthetic-combined.json', mimeType: 'application/json', buffer: Buffer.from(backup),
    });
    await page.getByRole('button', { name: 'Replace listed data' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Backup restored after explicit confirmation' })).toBeVisible();
    await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
    const results = page.getByRole('complementary', { name: 'Forecast results' });
    await expect(results.getByRole('heading', { name: 'Forecast results' })).toBeVisible();
    const originalForecast = await results.innerText();
    await page.getByRole('button', { name: 'Bookkeeping', exact: true }).click();
    await page.reload();
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');
    await page.close();

    release = second;
    const upgraded = await context.newPage();
    await upgraded.goto(url);
    await upgraded.getByRole('button', { name: 'Backup & settings' }).click();
    await upgraded.getByRole('button', { name: 'Check for app update' }).click();
    await expect(upgraded.getByRole('button', { name: 'Update now' })).toBeEnabled();
    await upgraded.setViewportSize({ width: 320, height: 800 });
    expect(await upgraded.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await upgraded.getByRole('button', { name: 'Update now' }).click();
    await upgraded.getByRole('button', { name: 'Confirm update & reload' }).click();
    await expect.poll(() => upgraded.evaluate(() => Reflect.get(globalThis, '__wealthflowTestRelease'))).toBe('B');

    await context.setOffline(true);
    await upgraded.close();
    const offline = await context.newPage();
    await offline.goto(url);
    await expect.poll(() => offline.evaluate(() => Reflect.get(globalThis, '__wealthflowTestRelease'))).toBe('B');
    await offline.locator('#ledger-month').fill('2027-01');
    const totals = offline.getByLabel('January 2027 recorded totals');
    await expect(totals).toContainText('$100.00');
    await expect(totals).toContainText('$12.25');
    await expect(totals).toContainText('$87.75');
    await expect(offline.getByText('Synthetic expense')).toBeVisible();
    await expect(offline.getByText('Synthetic trip').first()).toBeVisible();
    await offline.getByRole('button', { name: 'Savings Plan', exact: true }).click();
    const offlineResults = offline.getByRole('complementary', { name: 'Forecast results' });
    await expect(offlineResults).toHaveText(originalForecast, { useInnerText: true });
    await offline.getByRole('button', { name: 'Backup & settings' }).click();
    await offline.getByLabel('Settings section').selectOption('bookkeeping');
    const downloading = offline.waitForEvent('download');
    await offline.getByRole('button', { name: 'Export combined JSON' }).click();
    const file = await (await downloading).path();
    if (!file) throw new Error('The combined backup was not downloaded.');
    const exported = JSON.parse(await readFile(file, 'utf8'));
    const original = JSON.parse(backup);
    expect(exported.plan).toEqual(original.plan);
    expect(exported.ledger.transactions).toHaveLength(original.ledger.transactions.length);
    expect(exported.ledger.transactions).toEqual(expect.arrayContaining(original.ledger.transactions));
    expect(exported.ledger.tags).toEqual(original.ledger.tags);
    expect(exported.ledger.transactions.reduce((sum: number, entry: { type: string; amount: string }) =>
      sum + (entry.type === 'income' ? 1 : -1) * Math.round(Number(entry.amount) * 100), 0)).toBe(8775);

    await offline.getByLabel('Import ledger, combined or plan JSON').setInputFiles({
      name: 'replacement-combined.json', mimeType: 'application/json', buffer: Buffer.from(replacementBackup),
    });
    await offline.getByRole('button', { name: 'Replace listed data' }).click();
    await expect(offline.getByRole('status').filter({ hasText: 'Backup restored after explicit confirmation' })).toBeVisible();
    const replacementDownload = offline.waitForEvent('download');
    await offline.getByRole('button', { name: 'Export combined JSON' }).click();
    const replacementFile = await (await replacementDownload).path();
    if (!replacementFile) throw new Error('The replacement backup was not downloaded.');
    const replaced = JSON.parse(await readFile(replacementFile, 'utf8'));
    const replacement = JSON.parse(replacementBackup);
    expect(replaced.plan).toEqual(replacement.plan);
    expect(replaced.ledger).toEqual(replacement.ledger);
    expect(replaced.plan).not.toEqual(exported.plan);
    expect(replaced.ledger).not.toEqual(exported.ledger);

    await offline.getByLabel('Import ledger, combined or plan JSON').setInputFiles(file);
    await offline.getByRole('button', { name: 'Replace listed data' }).click();
    await expect(offline.getByRole('status').filter({ hasText: 'Backup restored after explicit confirmation' })).toBeVisible();
    const afterRestore = offline.waitForEvent('download');
    await offline.getByRole('button', { name: 'Export combined JSON' }).click();
    const restoredFile = await (await afterRestore).path();
    if (!restoredFile) throw new Error('The restored backup was not downloaded.');
    const restored = JSON.parse(await readFile(restoredFile, 'utf8'));
    expect(restored.plan).toEqual(exported.plan);
    expect(restored.ledger).toEqual(exported.ledger);
  } finally {
    await context.setOffline(false);
    if (server.listening) await new Promise<void>((done, reject) => server.close((error) => error ? reject(error) : done()));
  }
  } finally {
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
  }
});
