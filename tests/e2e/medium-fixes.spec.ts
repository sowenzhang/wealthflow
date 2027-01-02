import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { serializeBackup } from '../../src/storage/backup';
import { syntheticPlan } from '../fixtures';

test('repeated paycheck cancellation, settings discard and baseline-only positions remain usable', async ({ page }) => {
  const plan = syntheticPlan();
  plan.accounts.push({
    accountId: 'second-brokerage', name: 'Synthetic second brokerage', kind: 'brokerage',
    startingCashCents: 100000, snapshotDate: plan.asOfDate, startingHoldings: [],
  });

  plan.purchaseSchedules.push({
    scheduleId: 'second-buy', label: 'Synthetic monthly buy', fundingAccountId: 'second-brokerage',
    destinationAccountId: 'second-brokerage', assetId: 'fund', amountCents: 5000, fractionalShares: true,
    startDate: plan.asOfDate, active: true,
    recurrence: { type: 'monthly', anchorDate: plan.asOfDate, day: 1, weekendPolicy: 'none' },
  });
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await page.getByLabel('Import plan JSON').setInputFiles({
    name: 'synthetic.json', mimeType: 'application/json',
    buffer: Buffer.from(serializeBackup(plan, '2028-02-01T00:00:00.000Z')),
  });
  await page.getByRole('button', { name: 'Replace plan with backup' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Backup restored' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Savings Plan' }).click();
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.getByRole('button', { name: 'Adjust forecast paycheck', exact: true }).click();
    await expect(page.getByLabel('Actual take-home pay (USD)')).toBeFocused();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  }
  await page.getByText('Explore a scenario', { exact: false }).click();
  await page.getByLabel('Scenario schedule').selectOption(JSON.stringify(['purchase', 'second-buy']));
  await page.getByLabel('Schedule active in scenario').uncheck();
  await page.getByRole('button', { name: 'Update scenario comparison' }).click();
  const row = page.getByRole('region', { name: 'Scenario comparison' })
    .getByRole('row', { name: /SYNTHETIC ending units.*Synthetic second brokerage/ });
  await expect(row.locator('td').nth(0)).toHaveText('30.000000');
  await expect(row.locator('td').nth(1)).toHaveText('0.000000');
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await page.getByText('Plan details & confidence settings').click();
  await page.getByLabel('Plan name', { exact: true }).fill('Synthetic unwanted change');
  await page.getByRole('button', { name: 'Back to Savings Plan' }).click();
  await expect(page.getByRole('button', { name: 'Apply scenario to saved plan' })).toBeDisabled();
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await page.getByRole('button', { name: 'Discard settings changes' }).click();
  await expect(page.getByLabel('Plan name', { exact: true })).toHaveValue(plan.displayName);
  await page.getByRole('button', { name: 'Back to Savings Plan' }).click();
  await expect(page.getByRole('button', { name: 'Apply scenario to saved plan' })).toBeEnabled();
});

test('account types remain distinct and readable on desktop and mobile', async ({ page }) => {
  const plan = syntheticPlan();
  for (const [kind, name] of [
    ['savings', 'Synthetic savings'],
    ['529', 'Synthetic education'],
    ['other-savings', 'Synthetic goal'],
  ] as const) {
    plan.accounts.push({ accountId: kind, name, kind, startingCashCents: 0, snapshotDate: plan.asOfDate, startingHoldings: [] });
  }
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await page.getByLabel('Import plan JSON').setInputFiles({
    name: 'synthetic.json', mimeType: 'application/json',
    buffer: Buffer.from(serializeBackup(plan, '2028-02-01T00:00:00.000Z')),
  });
  await page.getByRole('button', { name: 'Replace plan with backup' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Backup restored' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Savings Plan' }).click();
  await page.getByRole('tab', { name: 'Accounts' }).click();
  const accounts = page.getByRole('region', { name: 'Accounts' });
  const rows = accounts.locator('.account-list > li');
  await expect(rows).toHaveCount(5);
  const shapes = await rows.locator('svg').evaluateAll((elements) => elements.map((element) => element.innerHTML));
  expect(new Set(shapes).size).toBe(5);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(accounts.getByText('Spendable / checking')).toBeVisible();
    await expect(accounts.getByText('Brokerage', { exact: true })).toBeVisible();
    await expect(accounts.getByText('Savings', { exact: true })).toBeVisible();
    await expect(accounts.getByText('529', { exact: true })).toBeVisible();
    await expect(accounts.getByText('Other savings goal')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    if (width === 320) {
      const identity = await rows.first().locator('.account-identity').boundingBox();
      const amount = await rows.first().locator('.amount-cell').boundingBox();
      expect(identity).not.toBeNull();
      expect(amount).not.toBeNull();
      expect(amount!.y).toBeGreaterThanOrEqual(identity!.y + identity!.height);
    }
    const violations = await new AxeBuilder({ page }).include('.account-list').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(violations.violations).toEqual([]);
  }
});
