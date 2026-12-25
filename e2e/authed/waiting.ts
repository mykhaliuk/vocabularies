import { expect, openCompose, readDevice } from './fixtures';
import { AFTER_THE_LIMIT, sessionCookie } from './unreliable-app';
import { APP_ORIGIN } from './unreliable-server';
import type { Page } from '@playwright/test';

export const CREATION = /^\/api\/entries$/;
export const WAITING = 'waiting to send';
export const WORDS_WAIT = 'Words or recordings on this device wait to be sent';

export const write = async (page: Page, word: string, gloss = '') => {
  const sheet = await openCompose(page);
  await page.locator('#compose-word').fill(word);
  await page.locator('#compose-gloss').fill(gloss);
  return sheet;
};

export const keep = async (page: Page, word: string, gloss = '') => {
  const sheet = await write(page, word, gloss);
  await sheet.getByRole('button', { name: /^keep$/i }).click();
  await expect(sheet).toBeHidden();
};

export const card = (page: Page, word: string) =>
  page.locator('.entry', { hasText: word });

export const listOnServer = async (page: Page) => {
  const answer = await fetch(`${APP_ORIGIN}/api/entries`, {
    headers: { cookie: await sessionCookie(page) },
  });
  const { entries } = (await answer.json()) as {
    entries: {
      id: string;
      word: string;
      saidAt: string;
      media: { status: string } | null;
    }[];
  };
  return entries;
};

export const wordsOnServer = async (page: Page) =>
  (await listOnServer(page)).map(({ word }) => word);

export const expectOnServer = (page: Page, words: string[]) =>
  expect.poll(() => wordsOnServer(page), AFTER_THE_LIMIT).toEqual(words);

export const itemsInOutbox = (page: Page) =>
  page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.addEventListener('success', () => resolve(request.result));
        request.addEventListener('error', () => reject(request.error));
      });
    const database = await settle(indexedDB.open('vocabu-outbox'));
    const items = await settle<{ word?: string; state: string }[]>(
      database.transaction('items').objectStore('items').getAll(),
    );
    database.close();
    return items;
  });

export const expectEmptyOutbox = (page: Page) =>
  expect.poll(() => itemsInOutbox(page), AFTER_THE_LIMIT).toEqual([]);

export const deleteWaiting = async (page: Page, word: string) => {
  await card(page, word).getByRole('button', { name: 'delete' }).click();
  await page.getByRole('button', { name: 'Delete word' }).click();
  await expect(card(page, word)).toHaveCount(0);
};

export const endSessionOnServer = async (page: Page) => {
  const cookie = await sessionCookie(page);
  await fetch(`${APP_ORIGIN}/api/auth/logout`, {
    method: 'POST',
    headers: { cookie },
  });
};

export const pressSignOut = async (page: Page) => {
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
};

export const accountOf = async (page: Page) => {
  await expect.poll(async () => (await readDevice(page)).email).toBeTruthy();
  return (await readDevice(page)).email ?? '';
};
