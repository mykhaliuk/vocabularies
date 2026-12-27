import { expect, settleHydration, test } from './fixtures';
import type { Page } from '@playwright/test';

const REMOVED_SCREENS = ['/saved', '/discover'];

const navigation = (page: Page) => page.getByRole('navigation');

const tab = (page: Page, name: string) =>
  navigation(page).getByRole('link', { name });

test('the navigation offers the feed, a new word and the profile', async ({
  authedPage,
}) => {
  await authedPage.goto('/feed');

  await expect(navigation(authedPage).getByRole('link')).toHaveCount(2);
  await expect(tab(authedPage, 'Feed')).toBeVisible();
  await expect(tab(authedPage, 'Profile')).toBeVisible();
  await expect(navigation(authedPage).getByRole('button')).toHaveCount(1);
  await expect(
    navigation(authedPage).getByRole('button', { name: 'New word' }),
  ).toBeVisible();
});

test('the navigation marks the current screen', async ({ authedPage }) => {
  await authedPage.goto('/feed');
  await settleHydration(authedPage);

  await tab(authedPage, 'Profile').click();

  await expect(authedPage).toHaveURL(/\/profile$/);
  await expect(tab(authedPage, 'Profile')).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(tab(authedPage, 'Feed')).not.toHaveAttribute(
    'aria-current',
    'page',
  );
});

for (const screen of REMOVED_SCREENS) {
  test(`${screen} gives the not-found page`, async ({ authedPage }) => {
    const answer = await authedPage.goto(screen);

    expect(answer?.status()).toBe(404);
    await expect(authedPage).toHaveTitle('Not found · Vocabu');
  });
}
