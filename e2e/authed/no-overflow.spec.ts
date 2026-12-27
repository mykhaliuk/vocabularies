import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';

const overflowPx = (page: Page) =>
  page.evaluate(() => {
    const el = document.documentElement;
    return el.scrollWidth - el.clientWidth;
  });

test('no authed screen scrolls horizontally', async ({ authedPage }) => {
  const created = await authedPage.request.post('/api/entries', {
    data: { word: 'bapple', gloss: 'apple, but rounder' },
  });
  expect(created.status()).toBe(201);
  const { entry } = (await created.json()) as { entry: { id: string } };

  const screens = ['/feed', '/profile', '/people', `/entries/${entry.id}`];
  for (const screen of screens) {
    await authedPage.goto(screen);
    await expect(authedPage.locator('#__nuxt')).toBeVisible();
    expect(await overflowPx(authedPage), screen).toBeLessThanOrEqual(0);
  }
});
