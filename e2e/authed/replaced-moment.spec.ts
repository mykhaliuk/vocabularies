import { clickUntil, expect, openInApp, settleHydration } from './fixtures';
import {
  addMomentElsewhere,
  blockMomentCopy,
  expectKeptMoments,
  keptMoments,
  lastPlayed,
  momentOf,
  SPIKE,
  TONE,
  watchPlayers,
} from './moments';
import { test } from './unreliable-app';
import { HAS_BUCKET } from './unreliable-server';
import type { Page } from '@playwright/test';

test.skip(!HAS_BUCKET, 'needs a reachable bucket');

const player = (page: Page) => page.locator('.audio');
const playButton = (page: Page) => page.locator('.audio__row');

const durationOf = (page: Page) => page.locator('.audio__time').textContent();

const replaceMoment = async (page: Page, file = SPIKE) => {
  const menu = page.locator('.actions__menu');
  await clickUntil(page.getByRole('button', { name: /more actions/i }), () =>
    expect(menu).toBeVisible({ timeout: 1000 }),
  );
  await page.getByRole('menuitem', { name: /edit word/i }).click();
  await expect(page.locator('.compose--open')).toBeVisible();
  await page.locator('.attach__input').setInputFiles(file);
  await page.getByRole('button', { name: /save changes/i }).click();
  await expect(page.locator('.compose--open')).toBeHidden({ timeout: 20_000 });
};

test('a replaced moment plays its new recording on the word screen', async ({
  app,
}) => {
  await watchPlayers(app);
  await blockMomentCopy(app);
  const { entryId, mediaId } = await addMomentElsewhere(app, 'bapple', TONE);
  await app.goto(`/entries/${entryId}`);
  await expect(player(app)).toBeVisible();
  const oldDuration = await durationOf(app);

  await replaceMoment(app);
  await playButton(app).click();
  await expect.poll(() => lastPlayed(app)).toContain(mediaId);

  await expect
    .poll(() => durationOf(app), { timeout: 30_000 })
    .not.toBe(oldDuration);
  const newMediaId = await momentOf(app, entryId);
  expect(newMediaId).not.toBe(mediaId);
  await playButton(app).click();
  await expect.poll(() => lastPlayed(app)).toContain(newMediaId);
});

test('a replaced moment arrives in the feed after the word screen is left', async ({
  app,
}) => {
  await watchPlayers(app);
  await blockMomentCopy(app);
  const { entryId, mediaId } = await addMomentElsewhere(app, 'bapple', TONE);
  await app.goto('/feed');
  await settleHydration(app);
  await playButton(app).click();
  await expect.poll(() => lastPlayed(app)).toContain(mediaId);

  await openInApp(app, `/entries/${entryId}`);
  await replaceMoment(app);
  await openInApp(app, '/feed');

  await expect
    .poll(() => momentOf(app, entryId), { timeout: 30_000 })
    .not.toBe(mediaId);
  const newMediaId = await momentOf(app, entryId);
  await expect(async () => {
    await playButton(app).click();
    expect(await lastPlayed(app)).toContain(newMediaId);
  }).toPass({ timeout: 20_000 });
});

test('the new recording takes the place of the old one on the device', async ({
  app,
}) => {
  const { entryId, mediaId } = await addMomentElsewhere(app, 'bapple', TONE);
  await app.goto(`/entries/${entryId}`);
  await expectKeptMoments(app, [mediaId]);

  await replaceMoment(app);
  await expect
    .poll(() => momentOf(app, entryId), { timeout: 30_000 })
    .not.toBe(mediaId);
  await expectKeptMoments(app, [(await momentOf(app, entryId)) as string]);
});

test('the second of two quick replacements is the one that stays', async ({
  app,
}) => {
  const { entryId } = await addMomentElsewhere(app, 'bapple', TONE);
  await app.goto(`/entries/${entryId}`);
  const sentIds: string[] = [];
  app.on('response', async (response) => {
    if (!response.url().endsWith(`/api/entries/${entryId}/media`)) return;
    const { upload } = (await response.json()) as {
      upload: { mediaId: string };
    };
    sentIds.push(upload.mediaId);
  });

  await replaceMoment(app, SPIKE);
  await replaceMoment(app, TONE);
  expect(sentIds).toHaveLength(2);

  const firstIsShownUntil = Date.now() + 6000;
  await app.route(`**/api/entries/${entryId}?*`, async (route) => {
    const response = await route.fetch();
    const word = (await response.json()) as { media: { mediaId: string } };
    if (Date.now() < firstIsShownUntil) {
      word.media.mediaId = sentIds[0] as string;
    }
    await route.fulfill({ response, json: word });
  });
  await expect
    .poll(() => keptMoments(app), { timeout: 30_000 })
    .toEqual([sentIds[1]]);
});
