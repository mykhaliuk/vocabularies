import {
  forgetAccount,
  expect,
  settleHydration,
  signIn,
  test,
  wordsInMemory,
} from './fixtures';
import type { Page, Route } from '@playwright/test';

const profileTab = (page: Page) =>
  page.getByRole('navigation').getByRole('link', { name: 'Profile' });

const openProfileByTap = async (page: Page) => {
  await settleHydration(page);
  await profileTab(page).click();
  await expect(page).toHaveURL(/\/profile$/);
};

const answerJson = (status: number) => (route: Route) =>
  route.fulfill({ status, contentType: 'application/json', body: '{}' });

const group = (page: Page, name: string) => page.getByRole('group', { name });

const saveName = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'Edit name' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('button', { name: 'Save' }).click();
};

// page.route() does not see requests that a service worker makes.
test.use({ serviceWorkers: 'block' });

test('a full load already shows whose account it is', async ({
  page,
  browser,
  baseURL,
}) => {
  const email = await signIn(page);
  const withoutScripts = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  const serverRendered = await withoutScripts.newPage();

  await serverRendered.goto('/profile');

  await expect(serverRendered.getByRole('heading', { level: 1 })).toHaveText(
    email,
  );
  await withoutScripts.close();
});

test('the name can be changed and survives a reload', async ({ page }) => {
  const email = await signIn(page);
  await openProfileByTap(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(email);

  await saveName(page, 'Калабуня');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Калабуня');
  await expect(page.getByText(email)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Калабуня');
});

test('a name that does not save stays in the field', async ({ authedPage }) => {
  await openProfileByTap(authedPage);
  await expect(
    authedPage.getByRole('button', { name: 'Edit name' }),
  ).toBeVisible();
  await authedPage.route('**/api/me', answerJson(500));

  await saveName(authedPage, 'Mira');

  await expect(authedPage.getByText("Couldn't save your name")).toBeVisible();
  await expect(authedPage.getByRole('textbox', { name: 'Name' })).toHaveValue(
    'Mira',
  );
});

const brokenPhotos: [string, (route: Route) => Promise<void>][] = [
  ['missing', (route) => route.fulfill({ status: 404 })],
  ['damaged', (route) => route.fulfill({ status: 200, body: 'not an image' })],
];
for (const [name, answer] of brokenPhotos) {
  test(`a ${name} photo falls back to the letter`, async ({ authedPage }) => {
    await authedPage.route('**/api/me', (route) =>
      route.fulfill({
        json: {
          email: 'mira@example.com',
          displayName: 'Mira',
          hasAvatar: true,
          avatarId: 'broken',
        },
      }),
    );
    await authedPage.route('**/api/me/avatar-url', (route) =>
      route.fulfill({ json: { url: '/broken-photo.png' } }),
    );
    await authedPage.route('**/broken-photo.png', answer);
    const asked = authedPage.waitForRequest('**/broken-photo.png');

    await openProfileByTap(authedPage);
    await asked;

    await expect(authedPage.locator('.v-avatar')).toHaveText('M');
  });
}

test('a file that is not a photo is refused before anything is sent', async ({
  authedPage,
}) => {
  await openProfileByTap(authedPage);
  let uploads = 0;
  await authedPage.route('**/api/me/avatar', (route) => {
    uploads += 1;
    return route.abort();
  });

  await authedPage.getByLabel('Change photo').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('notes'),
  });

  await expect(authedPage.getByText('Only PNG or JPEG')).toBeVisible();
  expect(uploads).toBe(0);
});

test('the dark theme applies at once and survives a reload', async ({
  authedPage,
}) => {
  await openProfileByTap(authedPage);
  const dark = group(authedPage, 'Theme').getByRole('button', { name: 'Dark' });

  await dark.click();

  const root = authedPage.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await authedPage.reload();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(dark).toHaveAttribute('aria-pressed', 'true');
});

test('the screen opens before its data and the settings already work', async ({
  authedPage,
}) => {
  await settleHydration(authedPage);
  await forgetAccount(authedPage);
  const gate = Promise.withResolvers<void>();
  await authedPage.route('**/api/me', async (route) => {
    await gate.promise;
    await route.continue();
  });

  await profileTab(authedPage).click();

  await expect(authedPage).toHaveURL(/\/profile$/);
  const loading = authedPage.getByText('Loading your profile');
  await expect(loading).toBeVisible();
  await group(authedPage, 'Theme')
    .getByRole('button', { name: 'Dark' })
    .click();
  await expect(authedPage.locator('html')).toHaveAttribute(
    'data-theme',
    'dark',
  );
  gate.resolve();
  await expect(
    authedPage.getByRole('button', { name: 'Edit name' }),
  ).toBeVisible();
  await expect(loading).toHaveCount(0);
});

const failures: [string, (route: Route) => Promise<void>][] = [
  ['a lost network', (route) => route.abort('internetdisconnected')],
  ['a server error', answerJson(503)],
];
for (const [name, fail] of failures) {
  test(`${name} keeps the settings and offers to try again`, async ({
    authedPage,
  }) => {
    await settleHydration(authedPage);
    await forgetAccount(authedPage);
    await authedPage.route('**/api/me', fail);

    await profileTab(authedPage).click();

    await expect(
      authedPage.getByText("couldn't load your profile"),
    ).toBeVisible();
    await expect(authedPage).toHaveURL(/\/profile$/);
    await group(authedPage, 'Theme')
      .getByRole('button', { name: 'Dark' })
      .click();
    await expect(authedPage.locator('html')).toHaveAttribute(
      'data-theme',
      'dark',
    );
    await expect(
      authedPage.getByRole('button', { name: 'Sign out' }),
    ).toBeEnabled();

    await authedPage.unroute('**/api/me');
    await authedPage.getByRole('button', { name: 'Try again' }).click();
    await expect(
      authedPage.getByRole('button', { name: 'Edit name' }),
    ).toBeVisible();
  });
}

test('a session that ended while it loaded goes to sign in without a claim', async ({
  authedPage,
}) => {
  await authedPage.request.post('/api/entries', { data: { word: 'bapple' } });
  await authedPage.goto('/feed');
  await expect(authedPage.getByText('bapple')).toBeVisible();
  await settleHydration(authedPage);
  expect(await wordsInMemory(authedPage)).toBe(1);
  await authedPage.route('**/api/me', answerJson(401));
  await authedPage.evaluate(() => {
    const seen = window as unknown as { claimSeen: boolean };
    seen.claimSeen = false;
    new MutationObserver(() => {
      if (document.body.innerText.includes("couldn't load your profile")) {
        seen.claimSeen = true;
      }
    }).observe(document.body, { childList: true, subtree: true });
  });

  await profileTab(authedPage).click();

  await expect(authedPage).toHaveURL(/\/login/);
  expect(await wordsInMemory(authedPage)).toBe(0);
  const claimSeen = await authedPage.evaluate(
    () => (window as unknown as { claimSeen: boolean }).claimSeen,
  );
  expect(claimSeen).toBe(false);
});

test('a session that ended before a save goes to sign in', async ({
  authedPage,
}) => {
  await openProfileByTap(authedPage);
  await expect(
    authedPage.getByRole('button', { name: 'Edit name' }),
  ).toBeVisible();
  await authedPage.route('**/api/me', answerJson(401));

  await saveName(authedPage, 'Mira');

  await expect(authedPage).toHaveURL(/\/login/);
});

test('an answer that arrives after the person left does not move them', async ({
  authedPage,
}) => {
  await openProfileByTap(authedPage);
  await expect(
    authedPage.getByRole('button', { name: 'Edit name' }),
  ).toBeVisible();
  const gate = Promise.withResolvers<void>();
  await authedPage.route('**/api/me', async (route) => {
    await gate.promise;
    await answerJson(401)(route);
  });
  await saveName(authedPage, 'Mira');
  // Not the feed: it reads words, and after a refusal that read leads to sign-in.
  await authedPage
    .getByRole('navigation')
    .getByRole('link', { name: 'Saved' })
    .click();
  await expect(authedPage).toHaveURL(/\/saved$/);

  const late = authedPage.waitForResponse('**/api/me');
  gate.resolve();
  await late;
  await authedPage.waitForTimeout(500);

  await expect(authedPage).toHaveURL(/\/saved$/);
});
