import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { serializeBackup } from '../../src/storage/backup';
import { syntheticPlan } from '../fixtures';

test('a fresh install opens account-free Bookkeeping and stores exact-cent entries', async ({ page }) => {
  await page.goto('/app/');
  await expect(page.getByRole('heading', { name: 'Bookkeeping' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bookkeeping', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Your savings plan' })).toHaveCount(0);

  const amount = page.getByLabel('Amount (USD)');
  const rows = page.getByRole('list', { name: / entries$/ }).getByRole('listitem');
  await amount.fill('0.10');
  await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(rows).toHaveCount(1);
  await amount.fill('0.20');
  await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: '−$0.10' })).toBeVisible();
  await expect(rows.filter({ hasText: '−$0.20' })).toBeVisible();
  await page.reload();
  await expect(rows).toHaveCount(2);
});

test('a saved entry is visible in the first desktop viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 768 });
  await page.goto('/app/');
  await page.getByLabel('Amount (USD)').fill('12.25');
  await page.getByLabel('Amount (USD)').press('Enter');
  const entry = page.getByRole('list', { name: / entries$/ }).getByRole('listitem').first();
  await expect(entry).toBeVisible();
  const bounds = await entry.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(768);
  for (let index = 0; index < 8; index += 1) {
    await page.getByLabel('Amount (USD)').fill('1.00');
    await page.getByLabel('Amount (USD)').press('Enter');
    await expect(page.getByRole('list', { name: / entries$/ }).getByRole('listitem')).toHaveCount(index + 2);
  }
  const review = await page.locator('.ledger-review').boundingBox();
  const lastEntry = await page.getByRole('list', { name: / entries$/ }).getByRole('listitem').last().boundingBox();
  expect(review!.y).toBeLessThan(lastEntry!.y);
});

test('capture controls do not overlap at the desktop layout breakpoint', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 768 });
  await page.goto('/app/');
  const controls = await Promise.all(['#entry-amount', '#entry-type', '#entry-category', '#entry-date']
    .map((selector) => page.locator(selector).boundingBox()));
  for (let index = 1; index < controls.length; index += 1) {
    expect(controls[index - 1]!.x + controls[index - 1]!.width).toBeLessThanOrEqual(controls[index]!.x);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1000);
});

test('Backup & settings replaces the workspace, retains drafts, and returns keyboard focus', async ({ page }) => {
  await page.goto('/app/');
  const amount = page.getByRole('region', { name: 'Bookkeeping' }).getByLabel('Amount (USD)');
  await amount.fill('12.25');
  const settings = page.getByRole('button', { name: 'Backup & settings' });
  await settings.press('Enter');
  await expect(page.getByRole('heading', { name: 'Backup & settings' })).toBeFocused();
  await expect(amount).toBeHidden();
  await expect(page.getByRole('button', { name: 'Export ledger JSON' })).toBeVisible();
  await page.getByLabel('Settings section').selectOption('planning');
  await expect(page.getByRole('heading', { name: 'Plan backup & restore' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Bookkeeping' }).click();
  await expect(settings).toBeFocused();
  await expect(amount).toHaveValue('12.25');

  await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Skip guide' }).click();
  await page.getByRole('button', { name: 'Add account', exact: true }).click();
  await page.getByLabel('Account name').fill('Synthetic draft');
  await settings.click();
  await expect(page.getByLabel('Account name')).toBeHidden();
  await page.getByRole('button', { name: 'Back to Savings Plan' }).click();
  await expect(page.getByLabel('Account name')).toHaveValue('Synthetic draft');
  await page.getByRole('button', { name: 'Bookkeeping', exact: true }).click();
  await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
  await expect(page.getByLabel('Account name')).toHaveValue('Synthetic draft');
});

test('a plan-only restore keeps the ledger draft and returns focus to the file control', async ({ page }) => {
  await page.goto('/app/');
  const amount = page.getByLabel('Amount (USD)');
  await amount.fill('12.25');
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  const file = page.getByLabel('Import ledger, combined or plan JSON');
  await file.setInputFiles({
    name: 'synthetic.json', mimeType: 'application/json',
    buffer: Buffer.from(serializeBackup(syntheticPlan(), '2028-02-01T00:00:00.000Z')),
  });
  await expect(page.getByRole('heading', { name: 'Review backup replacement' })).toBeFocused();
  await expect(page.getByText('Selected file: synthetic.json')).toBeVisible();
  await page.getByRole('button', { name: 'Replace listed data' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Backup restored' })).toBeVisible();
  await expect(file).toBeFocused();
  await page.getByRole('button', { name: 'Back to Bookkeeping' }).click();
  await expect(amount).toHaveValue('12.25');
});

test('backup history updates in another open tab', async ({ page, context }) => {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await expect(page.getByText(/No browser download recorded/)).toBeVisible();
  const other = await context.newPage();
  await other.goto('/app/');
  await other.getByRole('button', { name: 'Backup & settings' }).click();
  const download = other.waitForEvent('download');
  await other.getByRole('button', { name: 'Export ledger JSON' }).click();
  await download;
  await expect(page.getByText(/Last browser download requested:.*\(ledger\)/)).toBeVisible();
  await other.close();
});

for (const width of [320, 1280]) {
  test(`ledger focus clears labels and trip dates stay optional at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/app/');
    const amount = page.getByLabel('Amount (USD)');
    await amount.focus();
    await expect(amount).toBeFocused();
    const outlineWidth = await amount.evaluate((control) => parseFloat(getComputedStyle(control).outlineWidth));
    expect(outlineWidth).toBeGreaterThan(0);
    await page.getByText('Create a tag', { exact: true }).click();
    await expect(page.getByLabel('Kind')).toHaveValue('general');
    await expect(page.getByRole('checkbox', { name: 'Add trip dates (optional)' })).toHaveCount(0);
    await page.getByLabel('Kind').selectOption('trip');
    await expect(page.getByLabel('Start date', { exact: true })).toBeHidden();
    await page.getByRole('checkbox', { name: 'Add trip dates (optional)' }).check();
    await expect(page.getByLabel('Start date', { exact: true })).toHaveAccessibleDescription(/do not limit/);
    await expect(page.getByLabel('End date', { exact: true })).toBeVisible();
    await amount.focus();
    const gaps = await page.locator('.ledger-form label:not(.check-label), .tag-form label:not(.check-label)').evaluateAll((labels, outlineClearance) =>
      labels.map((label) => {
        const text = document.createRange();
        text.selectNode(label.firstChild!);
        const control = label.querySelector('input, select')!;
        return control.getBoundingClientRect().top - text.getBoundingClientRect().bottom - outlineClearance;
      }), outlineWidth + await amount.evaluate((control) => parseFloat(getComputedStyle(control).outlineOffset)));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  });
}

for (const width of [320, 1280]) {
  test(`review views fit, reconcile, and pass accessibility checks at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/app/');
    const amount = page.getByLabel('Amount (USD)');
    const rows = page.getByRole('list', { name: / entries$/ }).getByRole('listitem');
    await amount.fill('12.50+7.50');
    await expect(page.getByText('Total $20.00')).toBeVisible();
    await page.getByRole('button', { name: 'Save entry' }).click();
    await expect(rows).toHaveCount(1);
    await amount.fill('5');
    await page.locator('#entry-category').selectOption({ label: 'Dining' });
    await page.getByRole('button', { name: 'Save entry' }).click();
    await expect(rows).toHaveCount(2);

    await page.getByRole('button', { name: /^Dining: \$5\.00/ }).click();
    await expect(rows).toHaveCount(1);
    await expect(page.getByText(/Showing 1 of 2 entries/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Clear filters' }).click();

    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await expect(page.getByRole('list', { name: /^Days in / }).getByRole('button', { name: /2 entries$/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);

    await page.getByRole('button', { name: 'Monthly Forecast', exact: true }).click();
    const expected = page.getByRole('form', { name: 'Add expected item' });
    await expected.getByLabel('Name').fill('Synthetic rent');
    await expected.getByLabel('Amount (USD)').fill('900');
    await expected.getByRole('button', { name: 'Add expected item' }).click();
    await expect(page.getByRole('button', { name: /^Record Synthetic rent/ })).toBeVisible();
    await page.locator('#allowance-amount').fill('150');
    await page.getByRole('button', { name: 'Save everyday spending' }).click();
    await expect(page.getByText('Partial estimate')).toBeVisible();
    await page.getByRole('button', { name: /^Record Synthetic rent/ }).click();
    await expect(page.getByLabel('Actual amount')).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('button', { name: 'Yearly Review', exact: true }).click();
    await expect(page.getByRole('heading', { name: / recorded and projected net$/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  });
}

test('Planning tab labels fit at 320px and Help returns to the page that opened it', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/app/');
  await page.addStyleTag({ content: '.app-shell-header .wordmark { letter-spacing: 1px; }' });
  const brand = (await page.locator('.brand').boundingBox())!;
  const settings = (await page.getByRole('button', { name: 'Backup & settings' }).boundingBox())!;
  expect(Math.abs((settings.y + settings.height / 2) - (brand.y + brand.height / 2))).toBeLessThan(2);
  expect(brand.x + brand.width).toBeLessThanOrEqual(settings.x);
  expect(settings.x + settings.width).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Skip guide' }).click();
  const overflowing = await page.locator('.workspace-tabs button').evaluateAll((tabs) =>
    tabs.filter((tab) => tab.scrollWidth > tab.clientWidth).map((tab) => tab.textContent));
  expect(overflowing).toEqual([]);

  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await page.getByRole('button', { name: 'Help about Wealthflow' }).click();
  await page.getByRole('button', { name: 'Back to Backup & settings' }).first().click();
  await expect(page.getByRole('heading', { name: 'Backup & settings' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Help about Wealthflow' })).toBeFocused();
});
