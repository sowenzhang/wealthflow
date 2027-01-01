import { expect, test } from '@playwright/test';
import { serializeBackup } from '../../src/storage/backup';
import { syntheticPlan } from '../fixtures';

test('projection uses the viewport, leads with a chart, and has no nested vertical scrolling', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await page.getByLabel('Import plan JSON').setInputFiles({
    name: 'synthetic.json', mimeType: 'application/json',
    buffer: Buffer.from(serializeBackup(syntheticPlan(), '2028-02-01T00:00:00.000Z')),
  });

  await page.getByRole('button', { name: 'Replace plan with backup' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Backup restored' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Savings Plan' }).click();
  await page.getByRole('tab', { name: 'Projection', exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  const forecast = page.getByRole('complementary', { name: 'Forecast results' });
  const chart = forecast.getByRole('img', { name: /cumulative balance projection/ });
  const bounds = await chart.boundingBox();
  await page.screenshot({ path: testInfo.outputPath('projection-desktop.png'), fullPage: true });
  expect(bounds).not.toBeNull();
  expect(bounds!.width).toBeGreaterThan(1000);
  expect(bounds!.height).toBeGreaterThanOrEqual(260);
  expect(bounds!.y + bounds!.height).toBeLessThan(1000);
  await forecast.getByText('View balance table', { exact: true }).click();
  const tableRegion = forecast.getByRole('region', { name: 'Projection table', exact: true });
  await expect(tableRegion.getByRole('columnheader', { name: 'Starting + net flows' })).toBeVisible();
  expect(await tableRegion.locator('thead th').evaluateAll((headers) =>
    headers.every((header) => getComputedStyle(header).whiteSpace === 'nowrap'))).toBe(true);
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(chart).toBeVisible();
  await tableRegion.scrollIntoViewIfNeeded();
  expect(await tableRegion.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await tableRegion.focus();
  await expect(tableRegion).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => tableRegion.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await tableRegion.evaluate((element) => {
    element.scrollLeft = 0;
    element.scrollIntoView({ block: 'start' });
  });
  await page.screenshot({ path: testInfo.outputPath('projection-table-mobile.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  expect(await page.evaluate(() => Array.from(document.querySelectorAll('main *')).filter((element) => {
    const style = getComputedStyle(element);
    return ['auto', 'scroll'].includes(style.overflowY) && element.scrollHeight > element.clientHeight;
  }).map((element) => element.className))).toEqual([]);
});

test('phone task tabs stay at the bottom, retain drafts and do not append the full forecast', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await page.getByLabel('Import plan JSON').setInputFiles({
    name: 'synthetic.json', mimeType: 'application/json',
    buffer: Buffer.from(serializeBackup(syntheticPlan(), '2028-02-01T00:00:00.000Z')),
  });
  await page.getByRole('button', { name: 'Replace plan with backup' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Backup restored' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('complementary', { name: 'Forecast results' })).toBeVisible();
  const cls = await page.evaluate(() => new Promise<number>((resolve) => {
    let total = 0;
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if ('hadRecentInput' in entry && !entry.hadRecentInput && 'value' in entry && typeof entry.value === 'number') total += entry.value;
      }
    });
    observer.observe({ type: 'layout-shift', buffered: true });
    setTimeout(() => { observer.disconnect(); resolve(total); }, 100);
  }));
  expect(cls).toBeLessThan(0.1);
  await page.getByRole('tab', { name: 'Recurring Investments', exact: true }).click();
  const nav = page.getByRole('tablist', { name: 'Plan workspace' });
  const originalBounds = await nav.boundingBox();
  expect(originalBounds!.y + originalBounds!.height).toBeCloseTo(844, 3);
  await expect(page.getByRole('complementary', { name: 'Forecast results' })).not.toBeVisible();
  await expect(page.getByLabel('Persistent forecast context')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('mobile-purchases-app.png') });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await nav.boundingBox()).toEqual(originalBounds);
  for (const tab of await nav.getByRole('tab').all()) {
    const box = await tab.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(await tab.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
  }
  await nav.getByRole('tab', { name: 'Income Sources', exact: true }).click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page.getByRole('button', { name: 'Add income', exact: true }).click();
  await page.getByLabel('Income name', { exact: true }).fill('Synthetic mobile draft');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await nav.getByRole('tab', { name: 'Transfers', exact: true }).click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await nav.getByRole('tab', { name: 'Income Sources', exact: true }).click();
  await expect(page.getByLabel('Income name', { exact: true })).toHaveValue('Synthetic mobile draft');
  await expect(nav.getByRole('tab', { name: 'Income Sources', exact: true })).toContainText('Draft');
  await nav.getByRole('tab', { name: 'Projection', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Forecast results' })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await nav.getByRole('tab', { name: 'Income Sources', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Forecast results' })).toBeVisible();
  expect(await nav.evaluate((element) => getComputedStyle(element).position)).not.toBe('fixed');
});
