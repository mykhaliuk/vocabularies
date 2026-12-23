import { readFile } from 'node:fs/promises';
import { expect, signIn, test } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';

test.skip(
  (process.env.S3_ENDPOINT ?? '.invalid').includes('.invalid'),
  'needs a reachable bucket',
);

const FIRST_PHOTO = 'public/icon-192.png';
const SECOND_PHOTO = 'public/icon-512.png';

const photo = (page: Page) => page.locator('main img');
const widthOf = (page: Page) =>
  photo(page).evaluate((image: HTMLImageElement) => image.naturalWidth);

const tap = async (page: Page, name: 'Feed' | 'Profile') => {
  await page
    .getByRole('navigation')
    .getByRole('link', { name, exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/${name.toLowerCase()}$`));
};

// Counts downloads from the bucket. The bucket is real, but local MinIO allows
// browser requests from the dev server's port only, hence the header.
const watchStorage = async (context: BrowserContext) => {
  const seen = { downloads: 0 };
  await context.route('**/avatars/**', async (route) => {
    if (route.request().method() === 'GET') seen.downloads += 1;
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'access-control-allow-origin': '*' },
    });
  });
  return seen;
};

const uploadElsewhere = async (page: Page, path: string) => {
  const minted = await page.request.post('/api/me/avatar', {
    data: { contentType: 'image/png' },
  });
  const { uploadUrl, key } = await minted.json();
  await page.request.put(uploadUrl, {
    headers: { 'Content-Type': 'image/png' },
    data: await readFile(path),
  });
  const confirmed = await page.request.post('/api/me/avatar/confirm', {
    data: { key },
  });
  expect(confirmed.status()).toBe(200);
};

const keptPhotos = (page: Page) =>
  page.evaluate(async () => {
    const cache = await caches.open('vocabu-avatars');
    return (await cache.keys()).length;
  });

const workerInControl = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller !== null);

const openWithPhoto = async (page: Page) => {
  const storage = await watchStorage(page.context());
  await signIn(page);
  await uploadElsewhere(page, FIRST_PHOTO);
  await page.goto('/feed');
  await workerInControl(page);
  await tap(page, 'Profile');
  await expect(photo(page)).toBeVisible();
  await expect.poll(() => widthOf(page)).toBe(192);
  await expect.poll(() => keptPhotos(page)).toBe(1);
  expect(storage.downloads).toBe(1);
  return storage;
};

test('later visits show the photo without a download', async ({ page }) => {
  const storage = await openWithPhoto(page);

  await tap(page, 'Feed');
  await tap(page, 'Profile');
  await expect.poll(() => widthOf(page)).toBe(192);

  const reopened = await page.context().newPage();
  await reopened.goto('/profile');
  await expect.poll(() => widthOf(reopened)).toBe(192);
  await reopened.waitForLoadState('networkidle');
  expect(storage.downloads).toBe(1);
});

test('the photo and the name do not wait for the profile request', async ({
  page,
}) => {
  await openWithPhoto(page);
  await tap(page, 'Feed');
  const gate = Promise.withResolvers<void>();
  await page.context().route('**/api/me', async (route) => {
    await gate.promise;
    await route.continue();
  });

  await tap(page, 'Profile');

  await expect(photo(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit name' })).toBeVisible();
  await expect(page.getByText('Loading your profile')).toHaveCount(0);
  gate.resolve();
});

test('a new photo shows at once and is not downloaded back', async ({
  page,
}) => {
  const storage = await openWithPhoto(page);

  await page.getByLabel('Change photo').setInputFiles(SECOND_PHOTO);
  await expect.poll(() => widthOf(page)).toBe(512);
  await expect.poll(() => keptPhotos(page)).toBe(1);

  await page.reload();
  await expect.poll(() => widthOf(page)).toBe(512);
  await page.waitForLoadState('networkidle');
  expect(storage.downloads).toBe(1);
});

test('a photo changed on another device is downloaded once', async ({
  page,
}) => {
  const storage = await openWithPhoto(page);
  await tap(page, 'Feed');
  await uploadElsewhere(page, SECOND_PHOTO);

  await tap(page, 'Profile');
  await expect.poll(() => widthOf(page)).toBe(512);
  await expect.poll(() => keptPhotos(page)).toBe(1);
  await page.reload();
  await expect.poll(() => widthOf(page)).toBe(512);
  await page.waitForLoadState('networkidle');

  expect(storage.downloads).toBe(2);
});

test('without a network the photo and the name are there', async ({ page }) => {
  await openWithPhoto(page);
  await page.getByLabel('Change photo').setInputFiles(SECOND_PHOTO);
  await expect.poll(() => widthOf(page)).toBe(512);
  await tap(page, 'Feed');
  await page.context().setOffline(true);

  await tap(page, 'Profile');

  await expect(photo(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit name' })).toBeVisible();

  await page.close({ runBeforeUnload: false });
  const reopened = await page.context().newPage();
  await reopened.goto('/profile');
  await expect.poll(() => widthOf(reopened)).toBe(512);
  await expect(reopened.getByText("couldn't load your profile")).toHaveCount(0);
});

test('signing out during a download leaves no photo behind', async ({
  page,
}) => {
  const storage = await openWithPhoto(page);
  await tap(page, 'Feed');
  await uploadElsewhere(page, SECOND_PHOTO);
  const gate = Promise.withResolvers<void>();
  await page.context().route('**/avatars/**', async (route) => {
    await gate.promise;
    await route.fallback();
  });
  const asked = page.waitForRequest('**/avatars/**');
  await tap(page, 'Profile');
  await asked;

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  gate.resolve();
  await expect.poll(() => storage.downloads).toBe(2);
  await page.waitForTimeout(500);

  expect(await keptPhotos(page)).toBe(0);
});

test('signing out during an upload leaves no photo behind', async ({
  page,
}) => {
  await openWithPhoto(page);
  const confirmed = Promise.withResolvers<number>();
  const gate = Promise.withResolvers<void>();
  await page.context().route('**/api/me/avatar/confirm', async (route) => {
    const response = await route.fetch();
    confirmed.resolve(response.status());
    await gate.promise;
    await route.fulfill({ response });
  });
  await page.getByLabel('Change photo').setInputFiles(SECOND_PHOTO);
  expect(await confirmed.promise).toBe(200);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  const answered = page.waitForResponse('**/api/me/avatar/confirm');
  gate.resolve();
  await answered;
  await page.waitForTimeout(500);

  expect(await keptPhotos(page)).toBe(0);
});

test('a session that ended leaves no photo behind', async ({ page }) => {
  await openWithPhoto(page);
  await tap(page, 'Feed');
  await page
    .context()
    .route('**/api/me', (route) => route.fulfill({ status: 401, json: {} }));

  await page
    .getByRole('navigation')
    .getByRole('link', { name: 'Profile' })
    .click();

  await expect(page).toHaveURL(/\/login/);
  expect(await keptPhotos(page)).toBe(0);
});

test('another person does not see the kept photo', async ({ page }) => {
  await openWithPhoto(page);

  await signIn(page);
  await tap(page, 'Profile');

  await expect(page.locator('main .v-avatar')).toBeVisible();
  await expect(photo(page)).toHaveCount(0);
  await expect.poll(() => keptPhotos(page)).toBe(0);
});
