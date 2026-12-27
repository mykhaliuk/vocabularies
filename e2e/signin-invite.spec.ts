import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const SCREENS = [
  { locale: 'en', landing: '/', message: 'Vocabu is by invitation for now.' },
  {
    locale: 'fr',
    landing: '/fr',
    message: 'Vocabu est sur invitation pour le moment.',
  },
  {
    locale: 'uk',
    landing: '/uk',
    message: 'Vocabu поки що лише за запрошенням.',
  },
];

const refuseEachAddress = (page: Page) =>
  page.route('**/api/auth/magic-link', (route) =>
    route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ statusCode: 403, statusMessage: 'invite only' }),
    }),
  );

const addressField = (page: Page) =>
  page.locator('input[type="email"]').first();

const askForLink = async (page: Page, message: string) => {
  await expect(async () => {
    await addressField(page).fill('stranger@example.com');
    await addressField(page).press('Enter');
    await expect(page.getByRole('alert')).toHaveText(message, {
      timeout: 2000,
    });
  }).toPass();
};

for (const { locale, landing, message } of SCREENS) {
  test.describe(`a refused address, ${locale}`, () => {
    test.use({ serviceWorkers: 'block' });

    test.beforeEach(async ({ context, baseURL }) => {
      await context.addCookies([
        { name: 'vocabu-locale', value: locale, url: baseURL },
      ]);
    });

    test('the sign-in screen says that Vocabu is by invitation', async ({
      page,
    }) => {
      await refuseEachAddress(page);
      await page.goto('/login');

      await askForLink(page, message);

      await expect(addressField(page)).toBeVisible();
    });

    test('the landing says that Vocabu is by invitation', async ({ page }) => {
      await refuseEachAddress(page);
      await page.goto(landing);

      await askForLink(page, message);

      await expect(addressField(page)).toBeVisible();
    });
  });
}
