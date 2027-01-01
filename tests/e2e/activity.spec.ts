import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const axe = async (page: import('@playwright/test').Page) =>
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);

for (const width of [320, 1280]) {
  test(`Activity log is reached from Backup & settings, holds no amounts and passes accessibility checks at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const rows = page.getByRole('list', { name: / entries$/ }).getByRole('listitem');
    await page.getByLabel('Amount (USD)').fill('42.75');
    await page.getByLabel('Description (optional)').fill('Synthetic cafe');
    await page.getByRole('button', { name: 'Save entry' }).click();
    await expect(rows).toHaveCount(1);
    await page.getByRole('button', { name: 'Delete Synthetic cafe' }).click();
    await expect(rows).toHaveCount(0);

    await page.getByRole('button', { name: 'Backup & settings' }).click();
    await expect(page.getByLabel('Keep activity for')).toHaveValue('3');
    await page.getByRole('button', { name: 'View activity log' }).click();
    await expect(page.getByRole('heading', { name: 'Activity log', level: 1 })).toBeFocused();
    const log = page.getByRole('article', { name: 'Activity log' });
    await expect(log.getByText('Add an entry')).toBeVisible();
    await expect(log.getByText('Delete an entry')).toBeVisible();
    await expect(log).not.toContainText('42.75');
    await expect(log).not.toContainText('Synthetic');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await axe(page);

    const download = page.waitForEvent('download');
    await log.getByRole('button', { name: 'Download log file' }).click();
    expect((await download).suggestedFilename()).toMatch(/^wealthflow-activity-\d{4}-\d{2}-\d{2}\.log$/);

    await log.getByRole('button', { name: 'Back to Backup & settings' }).click();
    await expect(page.getByRole('button', { name: 'View activity log' })).toBeFocused();
    await axe(page);
  });
}
