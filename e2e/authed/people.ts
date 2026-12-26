import { request as requests } from '@playwright/test';
import pg from 'pg';
import { clickUntil, expect } from './fixtures';
import { sessionCookie } from './unreliable-app';
import { APP_ORIGIN } from './unreliable-server';
import type { APIRequestContext, Page } from '@playwright/test';

export interface Person {
  id: string;
  name: string;
  rel: string | null;
  birthday: string | null;
  tone: string;
  wordCount: number;
}

export interface Word {
  id: string;
  word: string;
  sid: string | null;
  updatedAt: string;
  speaker: {
    name: string;
    tone: string;
    rel: string | null;
    birthday: string | null;
  } | null;
}

export const MIRA = {
  name: 'Mira',
  rel: 'my daughter',
  birthday: '2024-09-10',
};

export const addPerson = async (
  request: APIRequestContext,
  data: Record<string, unknown> = MIRA,
) => {
  const answer = await request.post('/api/speakers', { data });
  expect(answer.status()).toBe(201);
  return ((await answer.json()) as { speaker: Person }).speaker;
};

export const addWord = async (
  request: APIRequestContext,
  data: Record<string, unknown>,
) => {
  const answer = await request.post('/api/entries', { data });
  expect(answer.status()).toBe(201);
  return ((await answer.json()) as { entry: Word }).entry;
};

export const listPeople = async (request: APIRequestContext) => {
  const answer = await request.get('/api/speakers');
  expect(answer.status()).toBe(200);
  return ((await answer.json()) as { speakers: Person[] }).speakers;
};

export const readWord = async (request: APIRequestContext, id: string) => {
  const answer = await request.get(`/api/entries/${id}`);
  expect(answer.status()).toBe(200);
  return ((await answer.json()) as { entry: Word }).entry;
};

export const changePerson = (
  request: APIRequestContext,
  id: string,
  data: unknown,
) => request.patch(`/api/speakers/${id}`, { data });

export const removePerson = (request: APIRequestContext, id: string) =>
  request.delete(`/api/speakers/${id}`);

export const withDatabase = async <T>(
  work: (client: pg.Client) => Promise<T>,
) => {
  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 10_000,
  });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
};

export const onAnotherDevice = async (page: Page) =>
  requests.newContext({
    baseURL: APP_ORIGIN,
    extraHTTPHeaders: { cookie: await sessionCookie(page) },
  });

export const personRow = (page: Page, name: string) =>
  page.getByRole('listitem').filter({ hasText: name });

export const openPersonSheet = async (page: Page, name: string | RegExp) => {
  const sheet = page.getByRole('dialog');
  await clickUntil(page.getByRole('button', { name }).first(), () =>
    expect(sheet).toBeVisible({ timeout: 1000 }),
  );
  return sheet;
};

export const renameOnScreen = async (page: Page, from: RegExp, to: string) => {
  const sheet = await openPersonSheet(page, from);
  await sheet.getByLabel('Name', { exact: true }).fill(to);
  await sheet.getByRole('button', { name: 'Save' }).click();
  return sheet;
};

export const removeOnScreen = async (page: Page, name: RegExp) => {
  const sheet = await openPersonSheet(page, name);
  await sheet.getByRole('button', { name: 'Remove from my people' }).click();
  await sheet.getByRole('button', { name: 'Yes, remove' }).click();
  return sheet;
};

export const readPeopleOnDevice = (page: Page) =>
  page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.addEventListener('success', () => resolve(request.result));
        request.addEventListener('error', () => reject(request.error));
      });
    const database = await settle(indexedDB.open('vocabu'));
    const transaction = database.transaction(['entries', 'meta']);
    const [kept, words] = await Promise.all([
      settle<{ people: { name: string }[] } | undefined>(
        transaction.objectStore('meta').get('people'),
      ),
      settle<{ word: string; speaker: { name: string } | null }[]>(
        transaction.objectStore('entries').getAll(),
      ),
    ]);
    database.close();
    return {
      people: kept?.people.map(({ name }) => name) ?? null,
      speakers: Object.fromEntries(
        words.map(({ word, speaker }) => [word, speaker?.name ?? null]),
      ),
    };
  });

export const forgetPeopleOnDevice = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('vocabu');
        request.addEventListener('error', () => reject(request.error));
        request.addEventListener('success', () => {
          const database = request.result;
          const transaction = database.transaction('meta', 'readwrite');
          transaction.objectStore('meta').delete('people');
          transaction.addEventListener('complete', () => {
            database.close();
            resolve();
          });
        });
      }),
  );
