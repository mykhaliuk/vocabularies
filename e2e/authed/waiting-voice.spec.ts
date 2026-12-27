import { clickUntil, expect } from './fixtures';
import { recordVoice } from './microphone';
import { FROM_DEVICE, expectPlaying, watchPlayers } from './moments';
import {
  announce,
  launchOffline,
  openWithWorker,
  test,
} from './unreliable-app';
import { HAS_BUCKET } from './unreliable-server';
import {
  accountOf,
  card,
  expectOnServer,
  keep,
  listOnServer,
  write,
} from './waiting';
import type { Page } from '@playwright/test';

test.skip(!HAS_BUCKET, 'needs the local bucket');

const expectReady = (page: Page) =>
  expect
    .poll(async () => (await listOnServer(page))[0]?.media?.status, {
      timeout: 30_000,
    })
    .toBe('ready');

test('a voice recorded without a network is sent later', async ({
  app,
  server,
}) => {
  await watchPlayers(app);
  await openWithWorker(app, '/feed');
  await accountOf(app);
  server.goDown();
  const sheet = await write(app, 'bapple');
  await recordVoice(app);
  await sheet.getByRole('button', { name: /^keep$/i }).click();
  await expect(sheet).toBeHidden();

  await launchOffline(app, server);
  await expect(card(app, 'bapple').locator('.audio__time')).toHaveText(
    /^0:0[1-9]$/,
  );
  await card(app, 'bapple').getByRole('button', { name: 'play' }).click();
  await expectPlaying(app, FROM_DEVICE);

  server.comeBack();
  await announce(app, 'online');
  await expectReady(app);
});

test('a word that exists gets a voice, also after a failed send', async ({
  app,
  server,
}) => {
  await openWithWorker(app, '/feed');
  await keep(app, 'bapple');
  await expectOnServer(app, ['bapple']);
  await card(app, 'bapple').locator('.entry__link').click();
  await clickUntil(app.getByRole('button', { name: /more actions/i }), () =>
    expect(app.locator('.actions__menu')).toBeVisible({ timeout: 1000 }),
  );
  await app.getByRole('menuitem', { name: /edit word/i }).click();
  await recordVoice(app);

  server.goDown();
  await app.getByRole('button', { name: /save changes/i }).click();
  const problem = app.locator('.attach__fail');
  await expect(problem).toContainText("couldn't upload that");

  const picker = app.waitForEvent('filechooser');
  await app.getByRole('button', { name: 'choose another' }).click();
  await (
    await picker
  ).setFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a clip'),
  });
  await expect(problem).toContainText('pick an audio or video file');
  await app.getByRole('button', { name: 'try again' }).click();
  await expect(problem).toContainText("couldn't upload that");

  server.comeBack();
  await app.getByRole('button', { name: 'try again' }).click();
  await expect(app.locator('.compose--open')).toHaveCount(0);
  await expectReady(app);
});
