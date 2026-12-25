import { readFileSync } from 'node:fs';
import pg from 'pg';
import { expect } from './fixtures';
import { sessionCookie } from './unreliable-app';
import { APP_ORIGIN } from './unreliable-server';
import type { Page } from '@playwright/test';

const readAsset = (name: string) =>
  readFileSync(new URL(`./assets/${name}`, import.meta.url));

export const TONE = {
  name: 'tone.m4a',
  mimeType: 'audio/mp4',
  buffer: readAsset('tone.m4a'),
};
export const SPIKE = {
  name: 'late-spike.m4a',
  mimeType: 'audio/mp4',
  buffer: readAsset('late-spike.m4a'),
};
export const CLIP = {
  name: 'clip.mp4',
  mimeType: 'video/mp4',
  buffer: readAsset('clip.mp4'),
};

export const grantPremium = async (email: string) => {
  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 10_000,
  });
  await client.connect();
  try {
    const { rowCount } = await client.query(
      `update users set plan = 'premium' where lower(email) = lower($1)`,
      [email],
    );
    expect(rowCount, `no user row for ${email}`).toBe(1);
  } finally {
    await client.end();
  }
};

type MomentFile = typeof TONE;

const READY_TIMEOUT_MS = 60_000;

export const waitUntilReady = (page: Page, mediaId: string) =>
  expect
    .poll(
      async () => {
        const answer = await page.request.get(
          `/api/media/status?mediaId=${mediaId}`,
        );
        const body = (await answer.json()) as {
          status: string;
          error?: string;
        };
        expect(body.status, body.error ?? '').not.toBe('failed');
        return body.status;
      },
      { timeout: READY_TIMEOUT_MS },
    )
    .toBe('ready');

interface UploadSlot {
  mediaId: string;
  key: string;
  uploadUrl: string;
}

const sendFile = async (page: Page, slot: UploadSlot, file: MomentFile) => {
  const put = await page.request.put(slot.uploadUrl, {
    headers: { 'Content-Type': file.mimeType },
    data: file.buffer,
  });
  expect(put.ok()).toBe(true);
  const confirmed = await page.request.post('/api/media/confirm', {
    data: { key: slot.key },
  });
  expect(confirmed.status()).toBe(200);
  await waitUntilReady(page, slot.mediaId);
};

const declarationOf = (file: MomentFile) => ({
  contentType: file.mimeType,
  sizeBytes: file.buffer.byteLength,
});

export const addMomentElsewhere = async (
  page: Page,
  word: string,
  file: MomentFile = TONE,
) => {
  const created = await page.request.post('/api/entries', {
    data: { word, media: declarationOf(file) },
  });
  expect(created.status()).toBe(201);
  const { entry, upload } = (await created.json()) as {
    entry: { id: string };
    upload: UploadSlot;
  };
  await sendFile(page, upload, file);
  return { entryId: entry.id, mediaId: upload.mediaId };
};

export const attachElsewhere = async (
  page: Page,
  entryId: string,
  file: MomentFile = TONE,
) => {
  const attached = await page.request.post(
    `${APP_ORIGIN}/api/entries/${entryId}/media`,
    {
      data: declarationOf(file),
      headers: { cookie: await sessionCookie(page) },
    },
  );
  expect(attached.status()).toBe(201);
  const { upload } = (await attached.json()) as { upload: UploadSlot };
  await sendFile(page, upload, file);
  return upload.mediaId;
};

export const momentOf = async (page: Page, entryId: string) => {
  const answer = await page.request.get(`/api/entries/${entryId}`);
  expect(answer.status()).toBe(200);
  const { media } = (await answer.json()) as {
    media: { mediaId: string } | null;
  };
  return media?.mediaId ?? null;
};

export const blockMomentCopy = (page: Page) =>
  page.route('**/api/media/status*', (route) => route.abort());

export const keptMoments = (page: Page) =>
  page.evaluate(async () => {
    const ids: string[] = [];
    for (const name of await caches.keys()) {
      if (!name.startsWith('vocabu-moments-')) continue;
      const files = await (await caches.open(name)).keys();
      ids.push(...files.map(({ url }) => url.split('/').at(-1) as string));
    }
    return ids.sort();
  });

export const expectKeptMoments = (page: Page, ids: string[]) =>
  expect
    .poll(() => keptMoments(page), { timeout: 15_000 })
    .toEqual([...ids].sort());

export const watchPlayers = (page: Page) =>
  page.addInitScript(() => {
    const players: { url: string; element: HTMLMediaElement }[] = [];
    Object.assign(window, { players });
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function playAndNote() {
      players.push({ url: this.src, element: this });
      return play.call(this);
    };
  });

interface Watched {
  players: { url: string; element: HTMLMediaElement }[];
}

export const firstPlayed = (page: Page) =>
  page.evaluate(() => {
    const [first] = (window as unknown as Watched).players;
    return first?.url ?? null;
  });

export const lastPlayed = (page: Page) =>
  page.evaluate(() => {
    const last = (window as unknown as Watched).players.at(-1);
    return last?.url ?? null;
  });

export const expectPlaying = (page: Page, address: RegExp) =>
  expect
    .poll(
      () =>
        page.evaluate(() => {
          const last = (window as unknown as Watched).players.at(-1);
          const hasMoved = (last?.element.currentTime ?? 0) > 0;
          return hasMoved ? (last?.url ?? null) : null;
        }),
      { timeout: 15_000 },
    )
    .toMatch(address);

export const FROM_DEVICE = /^blob:/;
export const FROM_NETWORK = /^http.*X-Amz-Signature/;

export const countPlayers = (page: Page) =>
  page.evaluate(() => (window as unknown as Watched).players.length);
