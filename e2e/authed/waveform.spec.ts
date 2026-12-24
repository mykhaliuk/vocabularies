import { expect, test } from './fixtures';
import { addMomentElsewhere, SPIKE } from './moments';
import type { Locator } from '@playwright/test';

// late-spike.m4a: 5s of quiet tone with a loud burst at 4.00–4.25s.
const NO_STORAGE =
  !process.env.S3_ENDPOINT || process.env.S3_ENDPOINT.includes('.invalid');

const SPIKE_START = 0.8;
const SPIKE_END = 0.85;
const SUBPIXEL = 0.5;

test.skip(
  NO_STORAGE,
  'needs a reachable bucket (MinIO in CI, infra:up locally)',
);

const measureWave = (player: Locator) =>
  player.locator('.audio__wave').evaluate((wave) => {
    const box = wave.getBoundingClientRect();
    const bars = [
      ...wave.querySelectorAll(
        '.audio__bars:not(.audio__bars--played) .audio__bar',
      ),
    ].map((bar) => bar.getBoundingClientRect());
    return {
      box: { left: box.left, right: box.right, height: box.height },
      bars: bars.map((bar) => ({
        left: bar.left,
        right: bar.right,
        height: bar.height,
      })),
    };
  });

const expectWholeClipInBox = async (player: Locator) => {
  await expect(player).toBeVisible();
  const { box, bars } = await measureWave(player);
  expect(bars.length).toBeGreaterThan(0);
  for (const bar of bars) {
    expect(bar.left).toBeGreaterThanOrEqual(box.left - SUBPIXEL);
    expect(bar.right).toBeLessThanOrEqual(box.right + SUBPIXEL);
  }

  const tallest = Math.max(...bars.map((bar) => bar.height));
  expect(tallest).toBeGreaterThanOrEqual(box.height - SUBPIXEL);
  const loud = bars.filter((bar) => bar.height >= tallest - SUBPIXEL);
  const width = box.right - box.left;
  for (const bar of loud) {
    const centre = (bar.left + bar.right) / 2 - box.left;
    expect(centre / width).toBeGreaterThan(SPIKE_START - 0.05);
    expect(centre / width).toBeLessThan(SPIKE_END + 0.05);
  }
};

test('a late loud moment is drawn in full, in the feed and on the word', async ({
  authedPage,
}) => {
  const { entryId } = await addMomentElsewhere(authedPage, 'spike', SPIKE);

  await authedPage.reload();
  await expectWholeClipInBox(authedPage.locator('.audio'));

  await authedPage.goto(`/entries/${entryId}`);
  await expectWholeClipInBox(authedPage.locator('.audio'));
});

test('a narrow screen thins the bars instead of cutting the clip', async ({
  authedPage,
}) => {
  await addMomentElsewhere(authedPage, 'spike', SPIKE);
  await authedPage.setViewportSize({ width: 320, height: 640 });

  await authedPage.reload();
  await expectWholeClipInBox(authedPage.locator('.audio'));
});
