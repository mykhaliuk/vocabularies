import { expect, signIn } from './fixtures';
import {
  addMomentElsewhere,
  CLIP,
  expectKeptMoments,
  expectPlaying,
  FROM_DEVICE,
  grantPremium,
  watchPlayers,
} from './moments';
import { AFTER_THE_LIMIT, openWithWorker, test } from './unreliable-app';
import { HAS_BUCKET } from './unreliable-server';

test.skip(!HAS_BUCKET, 'needs a reachable bucket');

test('a video that was never played plays without a network', async ({
  browser,
  server,
}) => {
  const context = await browser.newContext({
    baseURL: server.origin,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await watchPlayers(page);
  await grantPremium(await signIn(page));
  const { mediaId } = await addMomentElsewhere(page, 'bapple', CLIP);
  await openWithWorker(page, '/feed');
  await expectKeptMoments(page, [mediaId]);

  server.goDown();
  await page.goto('/feed');
  const row = page.locator('.video__row');
  await expect(row).toBeVisible(AFTER_THE_LIMIT);
  await row.click();
  await expectPlaying(page, FROM_DEVICE);
  await context.close();
});
