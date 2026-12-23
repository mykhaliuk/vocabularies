import { randomBytes, randomUUID } from 'node:crypto';
import {
  expect,
  findMagicLink,
  serverLogSize,
  settleHydration,
  signIn,
  test as base,
  uniqueEmail,
  wordsInMemory,
} from './fixtures';
import { NEW_SESSION_COOKIE } from '../../shared/new-session';
import { PWA_API_CACHE } from '../../shared/pwa-caches';
import { APP_ORIGIN, startUnreliableServer } from './unreliable-server';
import type { UnreliableServer } from './unreliable-server';
import type { Page } from '@playwright/test';

const RAW_KEY = /\b(?:app|login|magicLink|offline)\.[a-z]\w*/;
const SLOWER_THAN_THE_LIMIT_MS = 6000;
const NEVER_MS = 60_000;
const AFTER_THE_LIMIT = { timeout: 15_000 };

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
  await settleHydration(page);
  await expect.poll(() => rememberedSession(page)).toBe('in');
};

const openProfile = async (page: Page) => {
  await page.goto('/profile');
  await settleHydration(page);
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
  await expect(page).toHaveURL(address, AFTER_THE_LIMIT);
  await expect(navigation(page)).toBeVisible(AFTER_THE_LIMIT);
  await expect(page.locator('body')).not.toContainText(RAW_KEY);
};

const expectSignIn = async (page: Page) => {
  await expect(page).toHaveURL(/\/login$/, AFTER_THE_LIMIT);
  await expect(signInForm(page)).toBeVisible();
  await expect(page.locator('body')).not.toContainText(RAW_KEY);
};

const rememberedSession = (page: Page) =>
  page.evaluate(() => localStorage.getItem('vocabu-session'));

const signOut = async (page: Page) => {
  await openProfile(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/:\d+\/$/, { timeout: 8000 });
};

const signOutWithoutNetwork = async (page: Page, server: UnreliableServer) => {
  await openProfile(page);
  server.goDown();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  expect(await rememberedSession(page)).toBe('leaving');
};

const askForLink = async (page: Page, email: string) => {
  const send = page.getByRole('button', { name: 'Send me a link' });
  await expect(async () => {
    await signInForm(page).fill('');
    await signInForm(page).fill(email);
    await expect(send).toBeEnabled({ timeout: 500 });
  }).toPass();
  await send.click();
};

const sessionCookie = async (page: Page) => {
  const cookies = await page.context().cookies();
  const session = cookies.find(({ name }) => name === 'vocabu_session');
  if (!session) throw new Error('the page has no session cookie');
  return `vocabu_session=${session.value}`;
};

const statusWithCookie = async (cookie: string) => {
  const answer = await fetch(`${APP_ORIGIN}/api/me`, {
    headers: { cookie },
  });
  return answer.status;
};

const savedAnswers = (page: Page) =>
  page.evaluate(async (name) => {
    const cache = await caches.open(name);
    const requests = await cache.keys();
    return requests.map(({ url }) => new URL(url).pathname);
  }, PWA_API_CACHE);

test('a launch without a network opens the feed', async ({ app, server }) => {
  server.goDown();

  await launchFromHomeScreen(app);

  await expectApp(app, /\/feed$/);
});

test('a launch opens the feed when the server never answers', async ({
  app,
  server,
}) => {
  server.goSilent();

  await launchFromHomeScreen(app);

  await expectApp(app, /\/feed$/);
});

test('a launch does not wait for the session check', async ({
  app,
  server,
}) => {
  let isProbeOver = false;
  app.on('requestfailed', (request) => {
    if (request.url().endsWith('/api/me')) isProbeOver = true;
  });
  server.delay(/^\/api\/me$/, NEVER_MS);

  await launchFromHomeScreen(app);
  await app.waitForURL('**/feed');

  expect(isProbeOver).toBe(false);
});

test('a reload without a network keeps the screen', async ({ app, server }) => {
  const word = `/entries/${randomUUID()}`;
  server.goDown();

  await app.reload();
  await expectApp(app, /\/feed$/);

  await app.goto(word);
  await expect(app).toHaveURL(new RegExp(`${word}$`));
  await expect(app.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(app.locator('body')).not.toContainText(RAW_KEY);
});

test('a signed-in person never stays on sign-in without a network', async ({
  app,
  server,
}) => {
  server.goDown();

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
  server.delay(/^\/saved$/, NEVER_MS);

  await app.goto('/saved', { timeout: 15_000 });

  await expectApp(app, /\/saved$/);
});

test('a launch without a network after sign-out opens sign-in', async ({
  app,
  server,
}) => {
  await signOut(app);
  await expect.poll(() => rememberedSession(app)).toBe('out');
  server.goDown();

  await launchFromHomeScreen(app);

  await expectSignIn(app);
  await app.goto('/feed');
  await expectSignIn(app);
});

test('a refusal closes a screen that opened from the device', async ({
  app,
  server,
}) => {
  await app.context().clearCookies({ name: 'vocabu_session' });
  server.delay(/^\/saved$/, NEVER_MS);

  await app.goto('/saved', { timeout: 15_000 });

  await expectSignIn(app);
  expect(await rememberedSession(app)).toBe('out');
});

test('a magic link on a slow network ends in the app', async ({
  app,
  server,
}) => {
  await signOut(app);
  const email = uniqueEmail('slow');
  const offset = await serverLogSize();
  await app.goto('/login');
  await askForLink(app, email);
  const link = new URL(await findMagicLink(email, offset));
  expect(await rememberedSession(app)).toBe('out');
  server.delay(/^\/api\/auth\/callback\b/, SLOWER_THAN_THE_LIMIT_MS);
  server.delay(/^\/(?:feed|api\/me)$/, NEVER_MS);

  await app.goto(`${link.pathname}${link.search}`, { timeout: 30_000 });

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
  await app.evaluate(() => fetch('/api/entries'));
  await expect.poll(() => savedAnswers(app)).toContain('/api/entries');
  expect(await savedAnswers(app)).not.toContain('/api/auth/callback');
});

test('a refusal removes the answers that the device kept', async ({ app }) => {
  await app.evaluate(() => fetch('/api/entries'));
  await expect.poll(() => savedAnswers(app)).toContain('/api/entries');

  await app.context().clearCookies({ name: 'vocabu_session' });
  await navigation(app).getByRole('link', { name: 'Profile' }).click();

  await expectSignIn(app);
  expect(await savedAnswers(app)).toEqual([]);
});

test('a link from another device removes what the last person left', async ({
  app,
}) => {
  await app.evaluate(() => fetch('/api/entries'));
  await expect.poll(() => savedAnswers(app)).toContain('/api/entries');
  const email = uniqueEmail('elsewhere');
  const offset = await serverLogSize();
  await app.request.post('/api/auth/magic-link', { data: { email } });
  const link = new URL(await findMagicLink(email, offset));

  await app.goto(`${link.pathname}${link.search}`);

  await expect(app).toHaveURL(/\/feed$/);
  await expect.poll(() => savedAnswers(app)).toEqual([]);
});

test('a sign-out without a network ends the session at the next launch', async ({
  app,
  server,
}) => {
  const cookie = await sessionCookie(app);
  await signOutWithoutNetwork(app, server);
  expect(await statusWithCookie(cookie)).toBe(200);

  server.comeBack();
  await launchFromHomeScreen(app);

  await expectSignIn(app);
  await expect.poll(() => rememberedSession(app)).toBe('out');
  expect(await statusWithCookie(cookie)).toBe(401);
});

test('a waiting sign-out is sent when the network returns', async ({ app }) => {
  const cookie = await sessionCookie(app);
  await openProfile(app);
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
  await signOutWithoutNetwork(app, server);
  server.comeBack();
  // The server accepts the sign-out before the screen is ready.
  await app.addInitScript(() => {
    const send = window.fetch;
    window.fetch = async (request, options) => {
      if (!String(request).endsWith('/api/auth/logout')) {
        return send(request, options);
      }
      void send(request, options);
      return Response.json({ ok: true });
    };
  });

  await app.goto('/saved');

  await expectSignIn(app);
  await expect.poll(() => rememberedSession(app)).toBe('out');
});

test('a sign-out does not wait for a silent server', async ({
  app,
  server,
}) => {
  server.delay(/^\/api\/auth\/logout$/, NEVER_MS);

  await signOut(app);

  expect(await rememberedSession(app)).toBe('leaving');
});

test('nobody signs in before the last sign-out is sent', async ({
  app,
  server,
}) => {
  await signOutWithoutNetwork(app, server);
  server.comeBack();
  server.failWith(/^\/api\/auth\/logout$/, 503);
  const requests: string[] = [];
  app.on('request', (request) => requests.push(request.url()));
  await app.goto('/login');

  await askForLink(app, uniqueEmail('early'));

  await expect(app.locator('main').getByRole('alert')).toBeVisible();
  expect(requests.some((url) => url.includes('magic-link'))).toBe(false);
});

test('an answer from before the sign-out does not sign in again', async ({
  app,
  server,
}) => {
  await openProfile(app);
  server.delayAnswer(/^\/api\/me$/, 2000);
  const lateAnswer = app.waitForResponse('**/api/me');
  await app.evaluate(() => {
    void fetch('/api/me');
  });

  await app.getByRole('button', { name: 'Sign out' }).click();
  await expect(app).toHaveURL(/:\d+\/$/);
  expect((await lateAnswer).status()).toBe(200);
  await app.waitForTimeout(300);

  expect(await rememberedSession(app)).toBe('out');
});

test('a sign-out closes the other tabs, also without a network', async ({
  app,
  server,
}) => {
  const otherTab = await app.context().newPage();
  await openWithWorker(otherTab, '/feed');

  await signOutWithoutNetwork(app, server);

  await expectSignIn(otherTab);
  expect(await wordsInMemory(otherTab)).toBe(0);
});

test('a link for another person closes the tab of the last one', async ({
  app,
}) => {
  await app.request.post('/api/entries', { data: { word: 'bapple' } });
  await openWithWorker(app, '/feed');
  await expect(app.getByText('bapple')).toBeVisible();
  const email = uniqueEmail('next');
  const offset = await serverLogSize();
  await app.request.post('/api/auth/magic-link', { data: { email } });
  const link = new URL(await findMagicLink(email, offset));

  const newTab = await app.context().newPage();
  await newTab.goto(`${link.pathname}${link.search}`);

  await expect(app.getByText('bapple')).toHaveCount(0);
  await expectApp(app, /\/feed$/);
  await expect(app.getByText('no words yet')).toBeVisible();
});

test('a link that never started the app does not undo a sign-out', async ({
  app,
  server,
}) => {
  const cookie = await sessionCookie(app);
  await openProfile(app);
  await app
    .context()
    .addCookies([{ name: NEW_SESSION_COOKIE, value: '1', url: server.origin }]);
  server.goDown();
  await app.getByRole('button', { name: 'Sign out' }).click();
  await expect(app).toHaveURL(/:\d+\/$/);

  server.comeBack();
  await launchFromHomeScreen(app);

  await expectSignIn(app);
  await expect.poll(() => rememberedSession(app)).toBe('out');
  expect(await statusWithCookie(cookie)).toBe(401);
});

test('Back after a sign-out does not show the last person', async ({ app }) => {
  await signOut(app);
  await app.goto('/fr');

  // Past the landing, to the page that the server rendered for this person.
  await app.evaluate(() => history.go(-2));

  await expectSignIn(app);
  expect(await rememberedSession(app)).toBe('out');
});

test('a language that was never used works without a network', async ({
  app,
  server,
}) => {
  await openProfile(app);
  server.goDown();

  await app.getByRole('button', { name: 'Українська' }).click();

  await expect(app.getByRole('heading', { name: 'Мова' })).toBeVisible();
  await app.reload();
  await expect(app.getByRole('heading', { name: 'Мова' })).toBeVisible();
  await expect(app.locator('body')).not.toContainText(RAW_KEY);
});
