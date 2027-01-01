import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

for (const width of [1280, 360]) {
  test(`help is accessible and preserves task drafts at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/app/');
    await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
    await page.getByRole('button', { name: 'Skip guide' }).click();
    await page.getByRole('button', { name: 'Add account', exact: true }).click();
    await page.getByLabel('Account name').fill('Synthetic help draft');
    const trigger = page.getByRole('button', { name: 'Help about Wealthflow' });
    const logo = page.locator('.wordmark');
    const iconBox = (await trigger.boundingBox())!;
    const logoBox = (await logo.boundingBox())!;
    expect(iconBox.width).toBeGreaterThanOrEqual(44);
    expect(iconBox.height).toBeGreaterThanOrEqual(44);
    expect(iconBox.x).toBeGreaterThanOrEqual(logoBox.x + logoBox.width);
    expect(iconBox.x - logoBox.x - logoBox.width).toBeLessThanOrEqual(10);
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'A guide to Wealthflow' })).toBeFocused();
    await expect(page.getByRole('navigation', { name: 'Workspaces' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    const accessibility = await new AxeBuilder({ page }).analyze();
    expect(accessibility.violations).toEqual([]);
    await page.getByRole('button', { name: 'Back to your workspace' }).last().click();
    await expect(trigger).toBeFocused();
    await expect(page.getByLabel('Account name')).toHaveValue('Synthetic help draft');
    await expect(page.getByRole('tab', { name: 'Accounts' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: 'Setup guide' }).click();
    await trigger.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Back to your workspace' }).first().click();
    await expect(page.getByRole('dialog', { name: 'Start with your accounts' })).toBeVisible();
  });
}
