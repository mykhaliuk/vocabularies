import { randomBytes } from 'node:crypto';
import {
  expect,
  findMagicLink,
  serverLogSize,
  settleHydration,
  signIn,
  test as base,
  uniqueEmail,
} from './fixtures';
import { startUnreliableServer } from './unreliable-server';
import type { UnreliableServer } from './unreliable-server';
import type { Page } from '@playwright/test';

const RAW_KEY = /\b(?:app|login|magicLink|offline)\.[a-z]\w*/;
const SLOWER_THAN_THE_LIMIT_MS = 3600;

const test = base.extend<{ server: UnreliableServer; app: Page }>({
  // oxlint-disable-next-line no-empty-pattern
  server: async ({}, use) => {
    const server = await startUnreliableServer();
    await use(server);
    server.close();
  },
  // Signed in, on the feed, with the worker in control: ready to lose the
  // network.
  app: async ({ browser, server }, use) => {
    const context = await browser.newContext({
      baseURL: server.origin,
      locale: 'en-US',
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await signIn(page);
    await openWithWorker(page, '/feed');
    await use(page);
    await context.close();
  },
});

const openWithWorker = async (page: Page, path: string) => {
  await page.goto(path);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
};

const launchFromHomeScreen = async (page: Page) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true });
  });
  await page.goto('/');
};

const navigation = (page: Page) => page.getByRole('navigation');
const signInForm = (page: Page) =>
  page.getByRole('textbox', { name: 'Your email' });

const expectApp = async (page: Page, address: RegExp) => {
  await expect(page).toHaveURL(address);
  await expect(navigation(page)).toBeVisible();
  await expect(page.locator('body')).not.toContainText(RAW_KEY);
};

const expectSignIn = async (page: Page) => {
  await expect(page).toHaveURL(/\/login$/);
  await expect(signInForm(page)).toBeVisible();
  await expect(page.locator('body')).not.toContainText(RAW_KEY);
};

const rememberedSession = (page: Page) =>
  page.evaluate(() => localStorage.getItem('vocabu-session'));

const signOut = async (page: Page) => {
  await settleHydration(page);
  await navigation(page).getByRole('link', { name: 'Profile' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
};

const sessionCookie = async (page: Page) => {
  const cookies = await page.context().cookies();
  const session = cookies.find(({ name }) => name === 'vocabu_session');
  return `vocabu_session=${session?.value}`;
};

const statusWithCookie = async (cookie: string) => {
  const answer = await fetch('http://localhost:3100/api/me', {
    headers: { cookie },
  });
  return answer.status;
};

const savedAnswers = (page: Page) =>
  page.evaluate(async () => {
    const cache = await caches.open('vocabu-api');
    const requests = await cache.keys();
    return requests.map(({ url }) => new URL(url).pathname);
  });

test('a launch without a network opens the feed', async ({ app, server }) => {
  server.goDown();

  await launchFromHomeScreen(app);

  await expectApp(app, /\/feed$/);
});

test('a launch does not wait for a slow session check', async ({
  app,
  server,
}) => {
  server.delay(/^\/api\/me$/, 30_000);

  await launchFromHomeScreen(app);

  await expect(app).toHaveURL(/\/feed$/, { timeout: 2500 });
});

test('a reload without a network keeps the screen', async ({ app, server }) => {
  const created = await app.request.post('/api/entries', {
    data: { word: 'bapple' },
  });
  const { entry } = await created.json();
  await app.goto('/feed');
  await app.waitForLoadState('networkidle');
  server.goDown();

  await app.reload();
  await expectApp(app, /\/feed$/);

  await app.goto(`/entries/${entry.id}`);
  await expect(app).toHaveURL(new RegExp(`/entries/${entry.id}$`));
  await expect(app.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(app.locator('body')).not.toContainText(RAW_KEY);

  await app.goto('/login');
  await expectApp(app, /\/feed$/);
});

test('an error of the server is not replaced by the app', async ({
  app,
  server,
}) => {
  server.failWith(/^\/feed$/, 503);

  const answer = await app.reload();

  expect(answer?.status()).toBe(503);
  await expect(app.locator('body')).toHaveText('fault');
});

test('a slow screen opens before the server answers', async ({
  app,
  server,
}) => {
  server.delay(/^\/saved$/, 30_000);

  await app.goto('/saved', { timeout: 10_000 });

  await expectApp(app, /\/saved$/);
});

test('a launch without a network after sign-out opens sign-in', async ({
  app,
  server,
}) => {
  await signOut(app);
  expect(await rememberedSession(app)).toBe('out');
  server.goDown();

  await launchFromHomeScreen(app);

  await expectSignIn(app);
  await app.goto('/feed');
  await expectSignIn(app);
});

test('a session that ended on the server opens sign-in, also later without a network', async ({
  app,
  server,
}) => {
  await app.context().clearCookies({ name: 'vocabu_session' });

  await launchFromHomeScreen(app);
  await expectSignIn(app);
  expect(await rememberedSession(app)).toBe('out');

  server.goDown();
  await app.goto('/');
  await expectSignIn(app);
});

test('a magic link on a slow network ends in the app', async ({
  app,
  server,
}) => {
  await signOut(app);
  const email = uniqueEmail('slow');
  const offset = await serverLogSize();
  await app.goto('/login');
  await signInForm(app).fill(email);
  await signInForm(app).press('Enter');
  const link = new URL(await findMagicLink(email, offset));
  await expect.poll(() => rememberedSession(app)).toBeNull();
  server.delay(
    /^\/(?:api\/auth\/callback|feed|api\/me)\b/,
    SLOWER_THAN_THE_LIMIT_MS,
  );

  await app.goto(`${link.pathname}${link.search}`);

  await expectApp(app, /\/feed$/);
});

test('the page with a confirmation code is not kept on the device', async ({
  app,
}) => {
  const email = uniqueEmail('code');
  const offset = await serverLogSize();
  await app.request.post('/api/auth/magic-link', {
    data: { email, pollKey: randomBytes(32).toString('base64url') },
  });
  const link = new URL(await findMagicLink(email, offset));

  await app.goto(`${link.pathname}${link.search}`);

  await expect(app.getByRole('status')).toHaveText(/^\s*\d{4}\s*$/);
  expect(await savedAnswers(app)).not.toContain('/api/auth/callback');
});

test('nothing of one person is left for the next one', async ({
  app,
  server,
}) => {
  await app.request.post('/api/entries', { data: { word: 'bapple' } });
  await app.goto('/profile');
  await navigation(app).getByRole('link', { name: 'Feed' }).click();
  await expect(app.getByText('bapple')).toBeVisible();
  await expect.poll(() => savedAnswers(app)).toContain('/api/entries');

  await app.context().clearCookies({ name: 'vocabu_session' });
  await navigation(app).getByRole('link', { name: 'Profile' }).click();
  await expectSignIn(app);
  expect(await savedAnswers(app)).toEqual([]);

  await signIn(app);
  await openWithWorker(app, '/feed');
  server.goDown();
  await launchFromHomeScreen(app);
  await expectApp(app, /\/feed$/);
  await expect(app.getByText('bapple')).toHaveCount(0);
});

test('a sign-out without a network ends the session at the next launch', async ({
  app,
  server,
}) => {
  const cookie = await sessionCookie(app);
  await app.goto('/profile');
  server.goDown();
  await app.getByRole('button', { name: 'Sign out' }).click();
  await expect(app).toHaveURL(/:\d+\/$/);
  expect(await rememberedSession(app)).toBe('leaving');
  expect(await statusWithCookie(cookie)).toBe(200);

  server.comeBack();
  await launchFromHomeScreen(app);

  await expectSignIn(app);
  await expect.poll(() => rememberedSession(app)).toBe('out');
  expect(await statusWithCookie(cookie)).toBe(401);
});

test('a waiting sign-out is sent when the network returns', async ({ app }) => {
  const cookie = await sessionCookie(app);
  await app.goto('/profile');
  await app.context().setOffline(true);
  await app.getByRole('button', { name: 'Sign out' }).click();
  await expect(app).toHaveURL(/:\d+\/$/);
  expect(await rememberedSession(app)).toBe('leaving');

  await app.context().setOffline(false);

  await expect.poll(() => rememberedSession(app)).toBe('out');
  expect(await statusWithCookie(cookie)).toBe(401);
});

test('a screen that the server renders after such a sign-out closes', async ({
  app,
  server,
}) => {
  await app.goto('/profile');
  server.goDown();
  await app.getByRole('button', { name: 'Sign out' }).click();
  await expect(app).toHaveURL(/:\d+\/$/);
  server.comeBack();

  await app.goto('/saved');

  await expectSignIn(app);
});

test('a language that was never used works without a network', async ({
  app,
  server,
}) => {
  await app.goto('/profile');
  await expect(app.getByRole('button', { name: 'Edit name' })).toBeVisible();
  server.goDown();

  await app.getByRole('button', { name: 'Українська' }).click();

  await expect(app.getByRole('heading', { name: 'Мова' })).toBeVisible();
  await app.reload();
  await expect(app.getByRole('heading', { name: 'Мова' })).toBeVisible();
  await expect(app.locator('body')).not.toContainText(RAW_KEY);
});
