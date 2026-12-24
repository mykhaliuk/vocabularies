import {
  expect,
  findMagicLink,
  serverLogSize,
  settleHydration,
  signIn,
  test as base,
} from './fixtures';
import { APP_ORIGIN, startUnreliableServer } from './unreliable-server';
import type { UnreliableServer } from './unreliable-server';
import type { Browser, Page } from '@playwright/test';

export const RAW_KEY = /\b(?:app|login|magicLink|offline)\.[a-z]\w*/;
export const SLOWER_THAN_THE_LIMIT_MS = 6000;
export const NEVER_MS = 60_000;
export const AFTER_THE_LIMIT = { timeout: 15_000 };

export const test = base.extend<{ server: UnreliableServer; app: Page }>({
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

export const openWithWorker = async (page: Page, path: string) => {
  await page.goto(path);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await settleHydration(page);
  await expect.poll(() => rememberedSession(page)).toBe('in');
};

export const openProfile = async (page: Page) => {
  await page.goto('/profile');
  await settleHydration(page);
};

export const launchFromHomeScreen = async (page: Page) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true });
  });
  await page.goto('/');
};

export const navigation = (page: Page) => page.getByRole('navigation');
export const signInForm = (page: Page) =>
  page.getByRole('textbox', { name: 'Your email' });

export const expectApp = async (page: Page, address: RegExp) => {
  await expect(page).toHaveURL(address, AFTER_THE_LIMIT);
  await expect(navigation(page)).toBeVisible(AFTER_THE_LIMIT);
  await expect(page.locator('body')).not.toContainText(RAW_KEY);
};

export const expectSignIn = async (page: Page) => {
  await expect(page).toHaveURL(/\/login$/, AFTER_THE_LIMIT);
  await expect(signInForm(page)).toBeVisible();
  await expect(page.locator('body')).not.toContainText(RAW_KEY);
};

export const rememberedSession = (page: Page) =>
  page.evaluate(() => localStorage.getItem('vocabu-session'));

export const signOut = async (page: Page) => {
  await openProfile(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/:\d+\/$/, { timeout: 8000 });
};

export const signOutWithoutNetwork = async (
  page: Page,
  server: UnreliableServer,
) => {
  await openProfile(page);
  server.goDown();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  expect(await rememberedSession(page)).toBe('leaving');
};

export const askForLink = async (page: Page, email: string) => {
  const send = page.getByRole('button', { name: 'Send me a link' });
  await expect(async () => {
    await signInForm(page).fill('');
    await signInForm(page).fill(email);
    await expect(send).toBeEnabled({ timeout: 500 });
  }).toPass();
  await send.click();
};

export const sessionCookie = async (page: Page) => {
  const cookies = await page.context().cookies();
  const session = cookies.find(({ name }) => name === 'vocabu_session');
  if (!session) throw new Error('the page has no session cookie');
  return `vocabu_session=${session.value}`;
};

export const statusWithCookie = async (cookie: string) => {
  const answer = await fetch(`${APP_ORIGIN}/api/me`, {
    headers: { cookie },
  });
  return answer.status;
};

export const cards = (page: Page) => page.locator('.entry__word');
export const launchOffline = async (
  page: Page,
  server: { goDown: () => void },
) => {
  server.goDown();
  await launchFromHomeScreen(page);
  await expectApp(page, /\/feed$/);
};

export const announce = (page: Page, name: 'online') =>
  page.evaluate((event) => window.dispatchEvent(new Event(event)), name);

export const openNewLink = async (page: Page, email: string) => {
  const offset = await serverLogSize();
  await page.request.post('/api/auth/magic-link', { data: { email } });
  const link = new URL(await findMagicLink(email, offset));
  await page.goto(`${link.pathname}${link.search}`);
  await expect(page).toHaveURL(/\/feed$/);
};

export const signInByCode = async (
  page: Page,
  browser: Browser,
  server: UnreliableServer,
  email: string,
) => {
  const offset = await serverLogSize();
  await askForLink(page, email);
  const link = new URL(await findMagicLink(email, offset));
  const context = await browser.newContext({ baseURL: server.origin });
  const mailbox = await context.newPage();
  await mailbox.goto(`${link.pathname}${link.search}`);
  const code = await mailbox.getByRole('status').innerText();
  await context.close();
  await page.getByLabel('Confirmation code').fill(code.trim());
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expectApp(page, /\/feed$/);
};

export type { UnreliableServer };
