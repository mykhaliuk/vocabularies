import { randomUUID } from 'node:crypto';
import { OWNER_HEADER, hashOwner } from '../../shared/entry-owner';
import { expect, signIn, test } from './fixtures';
import { TONE } from './moments';
import { HAS_BUCKET } from './unreliable-server';
import type { APIRequestContext } from '@playwright/test';

interface Created {
  entry: { id: string; word: string };
  media: { status: string } | null;
}

const create = (
  request: APIRequestContext,
  data: Record<string, unknown>,
  headers: Record<string, string> = {},
) => request.post('/api/entries', { data, headers });

const listWords = async (request: APIRequestContext) => {
  const answer = await request.get('/api/entries');
  const { entries } = (await answer.json()) as { entries: { word: string }[] };
  return entries.map(({ word }) => word);
};

test('ten requests at once with one id give one word', async ({
  authedPage,
}) => {
  const { request } = authedPage;
  const id = randomUUID();

  const answers = await Promise.all(
    Array.from({ length: 10 }, () => create(request, { id, word: 'bapple' })),
  );

  expect(answers.map((answer) => answer.status())).toEqual(
    Array.from({ length: 10 }, () => 201),
  );
  expect(await listWords(request)).toEqual(['bapple']);
});

test('a repeat answers with the word as it is now', async ({ authedPage }) => {
  const { request } = authedPage;
  const id = randomUUID();
  await create(request, { id, word: 'bapple' });
  await request.patch(`/api/entries/${id}`, { data: { word: 'corrected' } });

  const repeat = await create(request, { id, word: 'bapple' });

  expect(repeat.status()).toBe(201);
  expect(((await repeat.json()) as Created).entry).toMatchObject({
    id,
    word: 'corrected',
  });
  expect(await listWords(request)).toEqual(['corrected']);
});

test('a repeat answers with a recording that was added since', async ({
  authedPage,
}) => {
  test.skip(!HAS_BUCKET, 'needs the local bucket');
  const { request } = authedPage;
  const id = randomUUID();
  await create(request, { id, word: 'bapple' });
  const attached = await request.post(`/api/entries/${id}/media`, {
    data: { contentType: TONE.mimeType, sizeBytes: TONE.buffer.byteLength },
  });
  const { upload } = (await attached.json()) as {
    upload: { uploadUrl: string; key: string };
  };
  await fetch(upload.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': TONE.mimeType },
    body: new Uint8Array(TONE.buffer),
  });
  await request.post('/api/media/confirm', { data: { key: upload.key } });

  const repeat = await create(request, { id, word: 'bapple' });

  expect(((await repeat.json()) as Created).media).not.toBeNull();
});

test('the id of another person is refused and tells nothing', async ({
  authedPage,
  browser,
}) => {
  const id = randomUUID();
  await create(authedPage.request, { id, word: 'secret' });
  const context = await browser.newContext();
  const other = await context.newPage();
  await signIn(other);

  const refused = await create(other.request, { id, word: 'mine' });

  expect(refused.status()).toBe(409);
  expect(await refused.text()).not.toContain('secret');
  expect(await listWords(other.request)).toEqual([]);
  expect(await listWords(authedPage.request)).toEqual(['secret']);
  await context.close();
});

test('a request that names another account changes nothing', async ({
  page,
}) => {
  const email = await signIn(page);
  const { request } = page;
  const own = { [OWNER_HEADER]: await hashOwner(email) };
  const foreign = { [OWNER_HEADER]: await hashOwner('bob@example.com') };
  const id = randomUUID();

  expect((await create(request, { id, word: 'w' }, foreign)).status()).toBe(
    409,
  );
  expect(await listWords(request)).toEqual([]);
  expect((await create(request, { id, word: 'w' }, own)).status()).toBe(201);

  const path = `/api/entries/${id}`;
  expect((await request.delete(path, { headers: foreign })).status()).toBe(409);
  expect(await listWords(request)).toEqual(['w']);
  expect((await request.delete(path, { headers: own })).status()).toBe(204);
});
