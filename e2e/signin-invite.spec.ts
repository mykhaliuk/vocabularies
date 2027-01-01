import type { Page, Route } from '@playwright/test';
import { expect, test } from './fixtures';

const BY_INVITATION = 'Vocabu is by invitation for now.';
const NOT_SENT = "We couldn't send the link. Try again in a moment.";

const refuse = (route: Route, statusMessage: string) =>
  route.fulfill({
    status: 403,
    contentType: 'application/json',
    body: JSON.stringify({ statusCode: 403, statusMessage }),
  });

const addressField = (page: Page) =>
  page.locator('input[type="email"]').first();

const askForLink = async (page: Page, outcome: () => Promise<void>) => {
  await expect(async () => {
    await addressField(page).fill('stranger@example.com');
    await addressField(page).press('Enter');
    await outcome();
  }).toPass();
};

const seesMessage = (page: Page, message: string) => () =>
  expect(page.getByRole('alert')).toHaveText(message, { timeout: 2000 });

test.describe('a refused address', () => {
  test.use({ serviceWorkers: 'block' });

  test('the landing says that Vocabu is by invitation', async ({ page }) => {
    await page.route('**/api/auth/magic-link', (route) =>
      refuse(route, 'invite only'),
    );
    await page.goto('/');

    await askForLink(page, seesMessage(page, BY_INVITATION));
  });

  test('another refusal gets the general message', async ({ page }) => {
    await page.route('**/api/auth/magic-link', (route) =>
      refuse(route, 'Forbidden'),
    );
    await page.goto('/login');

    await askForLink(page, seesMessage(page, NOT_SENT));
  });

  test('a refusal of a second request brings the form back', async ({
    page,
  }) => {
    let listIsClosed = false;
    await page.route('**/api/auth/magic-link', (route) =>
      listIsClosed
        ? refuse(route, 'invite only')
        : route.fulfill({ json: { ok: true } }),
    );
    await page.goto('/login');
    await askForLink(page, () =>
      expect(
        page.getByRole('heading', { name: 'Check your inbox' }),
      ).toBeVisible({ timeout: 2000 }),
    );
    listIsClosed = true;

    await page.getByRole('button', { name: 'Resend' }).click();

    await expect(page.getByRole('alert')).toHaveText(BY_INVITATION);
    await expect(addressField(page)).toBeVisible();
  });
});
