import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

for (const width of [1280, 360]) {
  test(`first-run guide stays usable and positioned at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/app/');
    await page.getByRole('button', { name: 'Savings Plan', exact: true }).click();
    const guide = page.getByRole('dialog');
    await expect(guide).toBeVisible();
    await expect(page.getByText('Step 1 of 3: Set up accounts')).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Forecast results' })).toHaveCount(0);

    for (let step = 0; step < 4; step++) {
      await expect(guide.getByText(`Quick guide · ${step + 1} of 4`)).toBeVisible();
      const bounds = (await guide.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(12);
      expect(bounds.y).toBeGreaterThanOrEqual(12);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 12);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(788);
      const anchor = page.locator('[data-guided="true"]');
      await expect(anchor).toHaveCount(1);
      const target = (await anchor.boundingBox())!;
      if (width === 360) {
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(target.y);
      } else {
        expect(bounds.y).toBeGreaterThanOrEqual(target.y + target.height);
      }
      await expect(guide.getByRole('heading')).toBeFocused();
      if (step < 3) await guide.getByRole('button', { name: 'Next tip' }).click();
    }
    await page.screenshot({ path: testInfo.outputPath(`first-run-${width}.png`) });
    const accessibility = await new AxeBuilder({ page }).analyze();
    expect(accessibility.violations).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(guide).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Setup guide' })).toBeFocused();
    await page.getByRole('button', { name: 'Go to Accounts' }).click();
    await page.getByRole('button', { name: 'Add account', exact: true }).click();
    await page.getByLabel('Account name').fill('Synthetic draft');
    await page.getByRole('button', { name: 'Setup guide' }).click();
    await guide.getByRole('button', { name: 'Next tip' }).click();
    await guide.getByRole('button', { name: 'Back', exact: true }).click();
    await guide.getByRole('button', { name: 'Skip guide' }).click();
    await expect(page.getByLabel('Account name')).toHaveValue('Synthetic draft');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Your savings plan' })).toBeVisible();
    await expect(guide).toHaveCount(0);
    await page.getByRole('button', { name: 'Setup guide' }).click();
    await page.setViewportSize({ width: width === 360 ? 1280 : 360, height: 800 });
    await expect.poll(async () => {
      const box = (await guide.boundingBox())!;
      const viewport = page.viewportSize()!;
      return box.x >= 12 && box.y >= 12 && box.x + box.width <= viewport.width - 12 &&
        box.y + box.height <= viewport.height - 12;
    }).toBe(true);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(async () => (await guide.boundingBox())!.y >= 12).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });
}
