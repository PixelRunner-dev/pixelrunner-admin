import { test, expect, type Page } from '@playwright/test';

// usdebtclock has a typeahead field, and a dropdown that is the source of a generated field.
async function reopen(page: Page) {
  await page
    .locator('[data-testid="applet-card"][data-applet-package-name="usdebtclock"]')
    .getByTestId('applet-configure-link')
    .click();
  await page.waitForURL(/\/applets\/.+/);
}

async function save(page: Page) {
  await page.getByTestId('applet-config-submit').click();
  await page.waitForURL(/\/applets$/);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/library/applets/usdebtclock');
  await expect(page.locator('.component--field-typeahead')).toBeVisible();
});

test('typeahead: needs a picked suggestion and shows it after reopening', async ({ page }) => {
  const input = page.getByRole('combobox', { expanded: false }).and(page.locator('#state'));
  const field = page.locator('.component--field-typeahead');

  await field.locator('input').fill('new');
  await expect(field.getByRole('option')).toHaveText(['New York', 'New Jersey']);
  await page.getByTestId('applet-config-submit').click();
  await expect(field.locator('input:invalid')).toBeVisible();

  await field.locator('input').fill('jers');
  await field.getByRole('option', { name: 'New Jersey' }).click();
  await expect(input).toHaveValue('New Jersey');
  await save(page);

  await reopen(page);
  await expect(field.locator('input')).toHaveValue('New Jersey');
  await save(page);
});

test('generated: extra fields follow the source and keep their saved value', async ({ page }) => {
  const label = page.locator('.component--field-generated input[type="text"]');
  await expect(page.getByTestId('field-generated-empty')).toBeVisible();

  await page.locator('.component--field-dropdown select').selectOption({ label: 'Per person' });
  await expect(label).toHaveValue('Each');
  await label.fill('My share');
  await save(page);

  await reopen(page);
  await expect(label).toHaveValue('My share');

  await page.locator('.component--field-dropdown select').selectOption({ label: 'Total' });
  await expect(page.getByTestId('field-generated-empty')).toBeVisible();
  await expect(label).toHaveCount(0);
});
