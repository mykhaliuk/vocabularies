import { clickUntil, expect, openCompose, test } from './fixtures';
import type { Page } from '@playwright/test';

const write = async (page: Page, word: string) => {
  await page.locator('#compose-word').fill(word);
};

const confirmSheet = (page: Page) => page.locator('.discard--open');

const cancelUntilAsked = (page: Page) =>
  clickUntil(page.getByRole('button', { name: /^cancel$/i }), () =>
    expect(confirmSheet(page)).toBeVisible({ timeout: 1000 }),
  );

const discardUntilClosed = (page: Page) =>
  clickUntil(page.getByRole('button', { name: /^discard$/i }), () =>
    expect(page.locator('.compose--open')).toBeHidden({ timeout: 1000 }),
  );

const countEntries = async (page: Page) => {
  const res = await page.request.get('/api/entries');
  const { entries } = (await res.json()) as { entries: unknown[] };
  return entries.length;
};

test.describe('dismissing the compose sheet (authed)', () => {
  test('an empty sheet closes without asking anything', async ({
    authedPage,
  }) => {
    const sheet = await openCompose(authedPage);

    await clickUntil(
      authedPage.getByRole('button', { name: /^cancel$/i }),
      () => expect(sheet).toBeHidden({ timeout: 1000 }),
    );

    await expect(confirmSheet(authedPage)).toHaveCount(0);
  });

  test('a written word is never dropped on the first tap', async ({
    authedPage,
  }) => {
    const sheet = await openCompose(authedPage);
    await write(authedPage, 'bapple');

    await cancelUntilAsked(authedPage);

    await expect(sheet).toBeVisible();
  });

  test('keeping editing gives the word back untouched', async ({
    authedPage,
  }) => {
    await openCompose(authedPage);
    await write(authedPage, 'bapple');
    await cancelUntilAsked(authedPage);

    await clickUntil(
      authedPage.getByRole('button', { name: /keep editing/i }),
      () => expect(confirmSheet(authedPage)).toHaveCount(0, { timeout: 1000 }),
    );

    await expect(authedPage.locator('#compose-word')).toHaveValue('bapple');
    await expect(authedPage.locator('.compose--open')).toBeVisible();
  });

  test('discarding closes the sheet and keeps no word', async ({
    authedPage,
  }) => {
    await openCompose(authedPage);
    await write(authedPage, 'bapple');
    await cancelUntilAsked(authedPage);

    await discardUntilClosed(authedPage);

    expect(await countEntries(authedPage)).toBe(0);
  });

  test('the scrim asks before it throws anything away', async ({
    authedPage,
  }) => {
    const sheet = await openCompose(authedPage);
    await write(authedPage, 'bapple');

    await authedPage
      .locator('.compose__scrim')
      .click({ position: { x: 5, y: 5 } });

    await expect(confirmSheet(authedPage)).toBeVisible();
    await expect(sheet).toBeVisible();
  });

  test('escape asks, and escaping again only closes the question', async ({
    authedPage,
  }) => {
    await openCompose(authedPage);
    await write(authedPage, 'bapple');

    await authedPage.keyboard.press('Escape');
    await expect(confirmSheet(authedPage)).toBeVisible();

    await authedPage.keyboard.press('Escape');

    await expect(confirmSheet(authedPage)).toHaveCount(0);
    await expect(authedPage.locator('.compose--open')).toBeVisible();
  });

  test('a chosen speaker is content too, so it asks', async ({
    authedPage,
  }) => {
    const made = await authedPage.request.post('/api/speakers', {
      data: { name: 'Mira', rel: 'my daughter' },
    });
    expect(made.ok()).toBe(true);
    await authedPage.reload();

    const sheet = await openCompose(authedPage);
    await clickUntil(
      authedPage.locator('.chips__chip', { hasText: 'Mira' }),
      () =>
        expect(authedPage.locator('.chips__chip--active')).toBeVisible({
          timeout: 1000,
        }),
    );

    await cancelUntilAsked(authedPage);

    await expect(sheet).toBeVisible();
  });

  test('the question takes the keyboard away from the sheet behind it', async ({
    authedPage,
  }) => {
    await openCompose(authedPage);
    await write(authedPage, 'bapple');

    await clickUntil(
      authedPage.getByRole('button', { name: /^cancel$/i }),
      () =>
        expect(
          authedPage.getByRole('button', { name: /keep editing/i }),
        ).toBeFocused({ timeout: 1000 }),
    );

    await expect(authedPage.locator('.compose__sheet')).toHaveAttribute(
      'inert',
      '',
    );
  });
});
