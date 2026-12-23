import { expect, settleHydration, test } from './fixtures';
import type { Page } from '@playwright/test';

const PRIVATE_CACHES = ['vocabu-api', 'vocabu-avatars'];

const seedPrivateCaches = (page: Page) =>
  page.evaluate(async (names) => {
    for (const name of names) {
      const cache = await caches.open(name);
      await cache.put('/private', new Response('private'));
    }
  }, PRIVATE_CACHES);

const remainingPrivateCaches = (page: Page) =>
  page.evaluate(async (names) => {
    const present = await caches.keys();
    return names.filter((name) => present.includes(name));
  }, PRIVATE_CACHES);

const wordsInMemory = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector('#__nuxt') as Element & {
      __vue_app__: {
        $nuxt: { payload: { state: Record<string, unknown[] | undefined> } };
      };
    };
    const { state } = root.__vue_app__.$nuxt.payload;
    return state['$sfeed-cache-entries']?.length ?? 0;
  });

// Reached by taps only: a page load would empty the memory under test.
const openSettingsWithWordInMemory = async (page: Page) => {
  const created = await page.request.post('/api/entries', {
    data: { word: 'bapple' },
  });
  expect(created.status()).toBe(201);
  await page.goto('/feed');
  await expect(page.getByText('bapple')).toBeVisible();
  await settleHydration(page);
  await page.getByRole('link', { name: 'Profile' }).click();
  await page.getByRole('link', { name: /account settings/i }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  expect(await wordsInMemory(page)).toBe(1);
  await seedPrivateCaches(page);
};

// The worker would answer and refill the caches behind the assertions.
test.use({ serviceWorkers: 'block' });

test('signing out ends the session and leaves no private data', async ({
  authedPage,
}) => {
  await openSettingsWithWordInMemory(authedPage);

  await authedPage.getByRole('button', { name: 'Sign out' }).click();

  await expect(authedPage).toHaveURL(/:\d+\/$/);
  expect(await remainingPrivateCaches(authedPage)).toEqual([]);
  expect(await wordsInMemory(authedPage)).toBe(0);
  const probe = await authedPage.request.get('/api/me');
  expect(probe.status()).toBe(401);
});

test('a failed sign-out request still leaves no private data', async ({
  authedPage,
}) => {
  await openSettingsWithWordInMemory(authedPage);
  await authedPage.route('**/api/auth/logout', (route) => route.abort());

  await authedPage.getByRole('button', { name: 'Sign out' }).click();

  await expect(authedPage).toHaveURL(/:\d+\/$/);
  expect(await remainingPrivateCaches(authedPage)).toEqual([]);
  expect(await wordsInMemory(authedPage)).toBe(0);
});

test('the sign-out button is off while the request is in flight', async ({
  authedPage,
}) => {
  await openSettingsWithWordInMemory(authedPage);
  const gate = Promise.withResolvers<void>();
  await authedPage.route('**/api/auth/logout', async (route) => {
    await gate.promise;
    await route.continue();
  });

  await authedPage.getByRole('button', { name: 'Sign out' }).click();
  await expect(
    authedPage.getByRole('button', { name: 'Signing out…' }),
  ).toBeDisabled();

  gate.resolve();
  await expect(authedPage).toHaveURL(/:\d+\/$/);
});
