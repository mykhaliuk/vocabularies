import { randomUUID } from 'node:crypto';
import { nanoid } from 'nanoid';
import { OWNER_HEADER, hashOwner } from '../../shared/entry-owner';
import { expect, signIn, test } from './fixtures';
import { TONE, momentOf, waitUntilReady } from './moments';
import { HAS_BUCKET } from './unreliable-server';
import type { APIRequestContext, Page } from '@playwright/test';

const DECLARED = {
  contentType: TONE.mimeType,
  sizeBytes: TONE.buffer.byteLength,
};

interface Attached {
  media: { mediaId: string; status: string };
  upload: { uploadUrl: string; key: string; mediaId: string } | null;
}

const keepWord = async (request: APIRequestContext) => {
  const id = randomUUID();
  const created = await request.post('/api/entries', {
    data: { id, word: 'bapple' },
  });
  expect(created.status()).toBe(201);
  return id;
};

const attach = (
  request: APIRequestContext,
  entryId: string,
  mediaId: string | undefined,
  headers: Record<string, string> = {},
) =>
  request.post(`/api/entries/${entryId}/media`, {
    data: { ...DECLARED, mediaId },
    headers,
  });

const readAttached = async (
  request: APIRequestContext,
  entryId: string,
  mediaId?: string,
) => {
  const answer = await attach(request, entryId, mediaId);
  expect(answer.status()).toBe(201);
  return (await answer.json()) as Attached;
};

const put = async (request: APIRequestContext, { upload }: Attached) => {
  const answer = await request.put(upload?.uploadUrl ?? '', {
    headers: { 'Content-Type': TONE.mimeType },
    data: TONE.buffer,
  });
  expect(answer.ok()).toBe(true);
};

const confirm = (request: APIRequestContext, { upload }: Attached) =>
  request.post('/api/media/confirm', { data: { key: upload?.key } });

const send = async (page: Page, attached: Attached) => {
  await put(page.request, attached);
  expect((await confirm(page.request, attached)).status()).toBe(200);
};

const codeOf = async (answer: { json: () => Promise<unknown> }) =>
  ((await answer.json()) as { data?: { code?: string } }).data?.code;

test('ten requests at once with one id give one recording', async ({
  authedPage,
}) => {
  const { request } = authedPage;
  const entryId = await keepWord(request);
  const mediaId = nanoid();

  await Promise.all(
    Array.from({ length: 10 }, () => readAttached(request, entryId, mediaId)),
  );

  expect(await momentOf(authedPage, entryId)).toBe(mediaId);
});

test('a second recording for the word is refused', async ({ authedPage }) => {
  const { request } = authedPage;
  const entryId = await keepWord(request);
  const first = await readAttached(request, entryId, nanoid());

  const refused = await attach(request, entryId, nanoid());

  expect(refused.status()).toBe(409);
  expect(await codeOf(refused)).toBe('ENTRY_MOMENT_CONFLICT');
  expect(await momentOf(authedPage, entryId)).toBe(first.media.mediaId);
});

test('the id of a recording of another word is refused', async ({
  authedPage: { request },
}) => {
  const mediaId = nanoid();
  await readAttached(request, await keepWord(request), mediaId);

  const refused = await attach(request, await keepWord(request), mediaId);

  expect(await codeOf(refused)).toBe('ENTRY_MOMENT_CONFLICT');
});

test('a removal that names a recording leaves another one', async ({
  authedPage,
}) => {
  const { request } = authedPage;
  const entryId = await keepWord(request);
  const { media } = await readAttached(request, entryId, nanoid());
  const remove = (mediaId: string) =>
    request.delete(`/api/entries/${entryId}/media?mediaId=${mediaId}`);

  expect((await remove(nanoid())).status()).toBe(204);
  expect(await momentOf(authedPage, entryId)).toBe(media.mediaId);

  expect((await remove(media.mediaId)).status()).toBe(204);
  expect(await momentOf(authedPage, entryId)).toBeNull();
});

test('a confirm says that the recording was removed, before it looks for the file', async ({
  authedPage: { request },
}) => {
  const entryId = await keepWord(request);
  const attached = await readAttached(request, entryId, nanoid());
  await request.delete(`/api/entries/${entryId}/media`);

  const refused = await confirm(request, attached);

  expect(refused.status()).toBe(404);
  expect(await codeOf(refused)).toBe('MEDIA_NOT_FOUND');
});

test('a request that names another account changes nothing', async ({
  page,
}) => {
  const email = await signIn(page);
  const { request } = page;
  const own = { [OWNER_HEADER]: await hashOwner(email) };
  const foreign = { [OWNER_HEADER]: await hashOwner('bob@example.com') };
  const entryId = await keepWord(request);
  const mediaId = nanoid();

  const refused = await attach(request, entryId, mediaId, foreign);
  expect(await codeOf(refused)).toBe('OWNER_MISMATCH');
  expect(await momentOf(page, entryId)).toBeNull();

  const attached = (await (
    await attach(request, entryId, mediaId, own)
  ).json()) as Attached;
  const foreignKey = attached.upload?.key.replace(/^[^/]+/, randomUUID());
  const unconfirmed = await request.post('/api/media/confirm', {
    data: { key: foreignKey },
    headers: foreign,
  });
  expect(await codeOf(unconfirmed)).toBe('OWNER_MISMATCH');

  const kept = await request.delete(`/api/entries/${entryId}/media`, {
    headers: foreign,
  });
  expect(await codeOf(kept)).toBe('OWNER_MISMATCH');
  expect(await momentOf(page, entryId)).toBe(mediaId);
});

test.describe('with the bucket', () => {
  test.skip(!HAS_BUCKET, 'needs the local bucket');

  test('a repeat after the confirm gets no new address', async ({
    authedPage,
  }) => {
    const entryId = await keepWord(authedPage.request);
    const mediaId = nanoid();
    const attached = await readAttached(authedPage.request, entryId, mediaId);
    await send(authedPage, attached);

    const repeat = await readAttached(authedPage.request, entryId, mediaId);
    expect(repeat).toMatchObject({ media: { mediaId }, upload: null });
  });

  test('a replacement that is on its way wins when it is ready', async ({
    authedPage,
  }) => {
    const { request } = authedPage;
    const entryId = await keepWord(request);
    const replacement = await readAttached(request, entryId);
    const waiting = await readAttached(request, entryId, nanoid());

    await send(authedPage, waiting);
    await waitUntilReady(authedPage, waiting.media.mediaId);
    expect(await momentOf(authedPage, entryId)).toBe(waiting.media.mediaId);

    await send(authedPage, replacement);
    await waitUntilReady(authedPage, replacement.media.mediaId);
    await expect
      .poll(() => momentOf(authedPage, entryId))
      .toBe(replacement.media.mediaId);
  });
});
