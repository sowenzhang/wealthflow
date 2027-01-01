import { expect, test } from '@playwright/test';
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
