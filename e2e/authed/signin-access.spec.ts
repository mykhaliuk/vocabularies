import { CLOSED_SIGNIN_URL, INVITED_ADDRESS } from './closed-signin';
import {
  expect,
  findMagicLink,
  serverLogSize,
  signIn,
  test,
  uniqueEmail,
} from './fixtures';
import type { APIRequestContext, Page } from '@playwright/test';

const BY_INVITATION = 'Vocabu is by invitation for now.';

const askClosedServer = (request: APIRequestContext, email: string) =>
  request.post(`${CLOSED_SIGNIN_URL}/api/auth/magic-link`, {
    data: { email },
  });

const addressField = (page: Page) =>
  page.getByRole('textbox', { name: 'Your email' });

const message = (page: Page) => page.getByRole('main').getByRole('alert');

test('a closed list sends a link to an account and to an invited address, and refuses another address with no-store', async ({
  page,
  request,
}) => {
  const withAccount = await signIn(page);

  const known = await askClosedServer(request, withAccount);
  const invited = await askClosedServer(request, INVITED_ADDRESS);
  const stranger = await askClosedServer(request, uniqueEmail('stranger'));

  expect(known.status()).toBe(200);
  expect(invited.status()).toBe(200);
  expect(stranger.status()).toBe(403);
  expect(stranger.headers()['cache-control']).toBe('no-store');
});

test('a link for an address that is not invited makes no account', async ({
  page,
  request,
}) => {
  const stranger = uniqueEmail('stranger');
  const offset = await serverLogSize();
  const sent = await request.post('/api/auth/magic-link', {
    data: { email: stranger },
  });
  expect(sent.status()).toBe(200);
  const link = new URL(await findMagicLink(stranger, offset));

  await page.goto(`${CLOSED_SIGNIN_URL}${link.pathname}${link.search}`);

  await expect(message(page)).toHaveText(BY_INVITATION);
  expect((await askClosedServer(request, stranger)).status()).toBe(403);
});

test('an installed app that gets the refusal asks for no code at its next launch', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true });
  });
  await page.goto(`${CLOSED_SIGNIN_URL}/login`);
  const asked = page.waitForRequest('**/api/auth/magic-link');
  await expect(async () => {
    await addressField(page).fill(uniqueEmail('stranger'));
    await addressField(page).press('Enter');
    await expect(message(page)).toHaveText(BY_INVITATION, { timeout: 2000 });
  }).toPass();
  expect((await asked).postDataJSON()).toHaveProperty('pollKey');

  await page.reload();

  await expect(async () => {
    await addressField(page).fill(uniqueEmail('stranger'));
    await expect(
      page.getByRole('button', { name: 'Send me a link' }),
    ).toBeEnabled({ timeout: 2000 });
  }).toPass();
  await expect(page.getByLabel('Confirmation code')).toHaveCount(0);
});
