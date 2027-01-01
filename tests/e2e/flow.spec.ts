import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const axe = async (page: import('@playwright/test').Page) =>
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);

for (const width of [320, 1280]) {
  test(`Flow reconciles recorded entries, drills into the ledger and passes accessibility checks at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/app/');
    const amount = page.getByLabel('Amount (USD)');
    const rows = page.getByRole('list', { name: / entries$/ }).getByRole('listitem');
    await amount.fill('20');
    await page.getByRole('button', { name: 'Save entry' }).click();
    await expect(rows).toHaveCount(1);
    await amount.fill('5');
    await page.locator('#entry-category').selectOption({ label: 'Dining' });
    await page.getByRole('button', { name: 'Save entry' }).click();
    await expect(rows).toHaveCount(2);

    await page.getByRole('button', { name: 'Wealth Flow', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Wealth Flow', level: 1 })).toBeVisible();
    const table = page.getByRole('table', { name: /recorded money went/ });
    await expect(table.getByRole('row', { name: /Total sources/ })).toContainText('$25.00');
    await expect(table.getByRole('row', { name: /Total uses/ })).toContainText('$25.00');
    await expect(page.getByText('Income unconfirmed', { exact: true }).first()).toBeVisible();
    await expect(page.locator('.flow-diagram svg')).toBeVisible({ visible: width > 760 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await axe(page);

    await table.getByRole('button', { name: 'Dining' }).click();
    await expect(page.getByRole('heading', { name: 'Dining · $5.00' })).toBeFocused();
    await page.getByRole('button', { name: 'Open this entry in the ledger' }).click();
    await expect(page.getByRole('heading', { name: / entries$/ })).toBeFocused();
    await expect(rows).toHaveCount(1);

    await page.getByRole('button', { name: 'Wealth Flow', exact: true }).click();
    await page.getByText('Estimate an essential reserve for Savings Plan (optional)').click();
    await axe(page);
    await page.getByRole('button', { name: 'Planned', exact: true }).click();
    await expect(page.getByText(/No saved plan yet/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await axe(page);
  });
}
