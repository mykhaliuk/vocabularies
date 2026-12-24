import {
  expect,
  openCompose,
  openInApp,
  settleDetailHydration,
  settleHydration,
  signIn,
  uniqueEmail,
  wordsOnDevice,
} from './fixtures';
import {
  addMomentElsewhere,
  countPlayers,
  expectKeptMoments,
  expectPlaying,
  FROM_DEVICE,
  FROM_NETWORK,
  keptMoments,
  TONE,
  watchPlayers,
} from './moments';
import {
  AFTER_THE_LIMIT,
  openWithWorker,
  signOut,
  test as base,
} from './unreliable-app';
import { HAS_BUCKET } from './unreliable-server';
import type { UnreliableServer } from './unreliable-server';
import type { Page } from '@playwright/test';

const NOT_HERE = "this one isn't on your phone. it needs a connection.";
const WONT_PLAY = "this one won't play right now.";
const STATUS_REQUEST = /^GET \/api\/media\/status/;

const fileOf = (mediaId: string) => new RegExp(`/${mediaId}/audio`);
const playButton = (page: Page) => page.locator('.audio__row');

const test = base.extend<{ phone: Page }>({
  phone: async ({ app }, use) => {
    await watchPlayers(app);
    await use(app);
  },
});

test.skip(!HAS_BUCKET, 'needs a reachable bucket');

const launchOffline = async (page: Page, server: UnreliableServer) => {
  server.goDown();
  await page.goto('/feed');
  await expect(playButton(page).first()).toBeVisible(AFTER_THE_LIMIT);
};

const changeWords = async (page: Page, entryId: string) => {
  for (let time = 0; time < 3; time++) {
    await openInApp(page, `/entries/${entryId}`);
    await expect(page.locator('.detail')).toBeVisible();
    await page.waitForTimeout(300);
    await openInApp(page, '/feed');
    await page.waitForTimeout(300);
  }
};

test('a moment that was never played plays without a network', async ({
  phone,
  server,
}) => {
  const { mediaId } = await addMomentElsewhere(phone, 'bapple');
  await openWithWorker(phone, '/feed');
  await expectKeptMoments(phone, [mediaId]);
  expect(server.countRequests(fileOf(mediaId))).toBe(1);

  await launchOffline(phone, server);
  const asked = server.countRequests(/^GET \/api\/entries\/|audio/);
  await playButton(phone).click();
  await expectPlaying(phone, FROM_DEVICE);
  expect(server.countRequests(/^GET \/api\/entries\/|audio/)).toBe(asked);
});

test('a network that is lost inside a file and returns brings that file', async ({
  phone,
  server,
}) => {
  const older = await addMomentElsewhere(phone, 'older');
  const newer = await addMomentElsewhere(phone, 'newer');
  server.cutAfter(fileOf(newer.mediaId), 1000);
  await openWithWorker(phone, '/feed');
  await expectKeptMoments(phone, [older.mediaId]);

  await changeWords(phone, older.entryId);
  expect(server.countRequests(fileOf(newer.mediaId))).toBe(1);

  server.forgetFaults();
  await phone.evaluate(() => window.dispatchEvent(new Event('online')));
  await expectKeptMoments(phone, [older.mediaId, newer.mediaId]);
});

test('a moment that is added here is copied when it is ready', async ({
  phone,
}) => {
  await openCompose(phone);
  await phone.locator('#compose-word').fill('bapple');
  await phone.locator('.attach__input').setInputFiles(TONE);
  await phone
    .locator('.compose--open')
    .getByRole('button', { name: /^keep/i })
    .click();
  await expect
    .poll(async () => (await keptMoments(phone)).length, { timeout: 30_000 })
    .toBe(1);
});

test('a deleted word takes its file along, from here and from elsewhere', async ({
  phone,
}) => {
  const first = await addMomentElsewhere(phone, 'first');
  const second = await addMomentElsewhere(phone, 'second');
  const third = await addMomentElsewhere(phone, 'third');
  await openWithWorker(phone, '/feed');
  await expectKeptMoments(phone, [
    first.mediaId,
    second.mediaId,
    third.mediaId,
  ]);

  await openInApp(phone, `/entries/${first.entryId}`);
  await settleDetailHydration(phone);
  await phone.getByRole('button', { name: /more actions/i }).click();
  await phone.getByRole('menuitem', { name: /delete/i }).click();
  await phone.getByRole('button', { name: /delete word/i }).click();
  await expectKeptMoments(phone, [second.mediaId, third.mediaId]);

  await phone.request.delete(`/api/entries/${second.entryId}`);
  await phone.goto('/feed');
  await expectKeptMoments(phone, [third.mediaId]);
});

const startSlowDownload = async (page: Page, server: UnreliableServer) => {
  const { mediaId } = await addMomentElsewhere(page, 'secret');
  server.delayAnswer(fileOf(mediaId), 4000);
  await page.goto('/profile');
  await expect
    .poll(() => server.countRequests(fileOf(mediaId)))
    .toBeGreaterThan(0);
};

const expectNothingAfterDownload = async (page: Page) => {
  await page.waitForTimeout(5000);
  expect(await keptMoments(page)).toEqual([]);
};

test('a sign-out during a download leaves nothing', async ({
  phone,
  server,
}) => {
  await startSlowDownload(phone, server);
  await phone.getByRole('button', { name: 'Sign out' }).click();
  await expect(phone).toHaveURL(/:\d+\/$/);
  await expectNothingAfterDownload(phone);
});

test('a sign-out in another tab during a download leaves nothing', async ({
  phone,
  server,
}) => {
  await startSlowDownload(phone, server);
  const otherTab = await phone.context().newPage();
  await signOut(otherTab);
  await expectNothingAfterDownload(otherTab);
});

test('files that could not be removed go away at the next start', async ({
  phone,
  server,
}) => {
  const { mediaId } = await addMomentElsewhere(phone, 'secret');
  await phone.addInitScript(() => {
    if (localStorage.getItem('test-allows-removal')) return;
    const remove = CacheStorage.prototype.delete;
    CacheStorage.prototype.delete = function (name) {
      const isMoments = name.startsWith('vocabu-moments-');
      return isMoments
        ? Promise.reject(new Error('broken'))
        : remove.call(this, name);
    };
  });
  await phone.goto('/feed');
  await expectKeptMoments(phone, [mediaId]);
  await signOut(phone);
  expect(await keptMoments(phone)).toEqual([mediaId]);

  await signIn(phone, uniqueEmail('next'));
  await phone.goto('/feed');
  await expect(phone.getByText('no words yet')).toBeVisible();
  const names = await phone.evaluate(() => caches.keys());
  const { epoch } = await phone.evaluate(
    () =>
      new Promise<{ epoch: string }>((resolve) => {
        const request = indexedDB.open('vocabu');
        request.addEventListener('success', () => {
          const meta = request.result.transaction('meta').objectStore('meta');
          const copy = meta.get('copy');
          copy.addEventListener('success', () => resolve(copy.result));
        });
      }),
  );
  expect(epoch).toBeTruthy();
  expect(names.some((name) => name.includes(epoch))).toBe(false);
  await signOut(phone);

  await phone.evaluate(() => localStorage.setItem('test-allows-removal', '1'));
  server.goDown();
  await phone.goto('/login');
  await expectKeptMoments(phone, []);
});

const pretendSize = (page: Page, sizeBytes: number) =>
  page.evaluate(async (bytes) => {
    const [name] = (await caches.keys()).filter((key) =>
      key.startsWith('vocabu-moments-'),
    );
    const cache = await caches.open(name as string);
    for (const file of await cache.keys()) {
      const body = await ((await cache.match(file)) as Response).blob();
      const headers = {
        'content-type': body.type,
        'x-moment-bytes': String(bytes),
      };
      await cache.put(file, new Response(body, { headers }));
    }
  }, sizeBytes);

test('no space for one moment costs the oldest ones, and no words', async ({
  phone,
}) => {
  const added = [];
  for (const word of ['a', 'b', 'c']) {
    added.push(await addMomentElsewhere(phone, word));
  }
  await openWithWorker(phone, '/feed');
  await expectKeptMoments(
    phone,
    added.map(({ mediaId }) => mediaId),
  );
  await pretendSize(phone, 3 * 1024 * 1024);

  await addMomentElsewhere(phone, 'd');
  await phone.addInitScript(() => {
    const { put } = Cache.prototype;
    let isFull = true;
    Cache.prototype.put = function (...options) {
      const isMoment = String(options[0]).startsWith('/kept-moment/');
      if (!isFull || !isMoment) return put.apply(this, options);
      isFull = false;
      return Promise.reject(new DOMException('full', 'QuotaExceededError'));
    };
  });
  await phone.goto('/feed');
  await expectKeptMoments(phone, [added[2]!.mediaId]);
  expect(await wordsOnDevice(phone)).toEqual(['d', 'c', 'b', 'a']);
});

test('words that do not fit take the room of the moments', async ({
  phone,
}) => {
  const { entryId, mediaId } = await addMomentElsewhere(phone, 'bapple');
  await openWithWorker(phone, '/feed');
  await expectKeptMoments(phone, [mediaId]);

  await phone.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await openInApp(phone, `/entries/${entryId}`);
  await expectKeptMoments(phone, []);

  await openInApp(phone, '/feed');
  await playButton(phone).click();
  await expectPlaying(phone, FROM_NETWORK);
});

test('a store that stalls during a download costs no kept file', async ({
  phone,
  server,
}) => {
  const { mediaId } = await addMomentElsewhere(phone, 'kept');
  await openWithWorker(phone, '/feed');
  await expectKeptMoments(phone, [mediaId]);

  const next = await addMomentElsewhere(phone, 'next');
  server.delayAnswer(fileOf(next.mediaId), 5000);
  await phone.goto('/feed');
  await expect
    .poll(() => server.countRequests(fileOf(next.mediaId)))
    .toBeGreaterThan(0);
  await phone.evaluate(() => {
    IDBDatabase.prototype.transaction = () => {
      throw new Error('stalled');
    };
  });
  await phone.waitForTimeout(7000);
  expect(await keptMoments(phone)).toEqual([mediaId]);
});

test('a device without storage streams and copies nothing', async ({
  app,
  server,
}) => {
  await app.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
  });
  await watchPlayers(app);
  await addMomentElsewhere(app, 'bapple');
  const asked = server.countRequests(STATUS_REQUEST);
  await app.goto('/feed');
  await settleHydration(app);
  await app.waitForTimeout(1500);
  expect(server.countRequests(STATUS_REQUEST)).toBe(asked);
  await playButton(app).click();
  await expectPlaying(app, FROM_NETWORK);
});

test('an older moment that does not fit is asked for once', async ({
  phone,
  server,
}) => {
  const older = await addMomentElsewhere(phone, 'older');
  const newer = await addMomentElsewhere(phone, 'newer');
  server.cutAfter(fileOf(older.mediaId), 1000);
  await openWithWorker(phone, '/feed');
  await expectKeptMoments(phone, [newer.mediaId]);
  await pretendSize(phone, 50 * 1024 * 1024);
  server.forgetFaults();

  const asked = server.countRequests(fileOf(older.mediaId));
  await phone.goto('/feed');
  await expect
    .poll(() => server.countRequests(fileOf(older.mediaId)))
    .toBe(asked + 1);
  await changeWords(phone, newer.entryId);
  expect(server.countRequests(fileOf(older.mediaId))).toBe(asked + 1);
  expect(await keptMoments(phone)).toEqual([newer.mediaId]);
});

test('a moment that is not on the device says so without a network', async ({
  phone,
  server,
}) => {
  const { mediaId } = await addMomentElsewhere(phone, 'bapple');
  server.failWith(fileOf(mediaId), 404);
  await openWithWorker(phone, '/feed');
  await expect
    .poll(() => server.countRequests(fileOf(mediaId)))
    .toBeGreaterThan(0);

  await launchOffline(phone, server);
  await playButton(phone).click();
  await expect(phone.getByText(NOT_HERE)).toBeVisible();
  await expect(phone.getByText(WONT_PLAY)).toHaveCount(0);

  server.forgetFaults();
  server.comeBack();
  await playButton(phone).click();
  await expectPlaying(phone, /./);
  await expect(phone.getByText(NOT_HERE)).toHaveCount(0);
});

const silenceKeptFiles = (page: Page) =>
  page.evaluate(() => {
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function () {
      if (this.src.startsWith('blob:')) this.removeAttribute('src');
      return play.call(this);
    };
  });

test('a device that stays silent about a kept file gets to the network', async ({
  phone,
  server,
}) => {
  const { mediaId } = await addMomentElsewhere(phone, 'bapple');
  await openWithWorker(phone, '/feed');
  await expectKeptMoments(phone, [mediaId]);
  await silenceKeptFiles(phone);

  server.goDown();
  await playButton(phone).click();
  await expect(phone.getByText(WONT_PLAY)).toBeVisible({ timeout: 10_000 });

  server.comeBack();
  await playButton(phone).click();
  await expectPlaying(phone, FROM_NETWORK);
  await expect(phone.locator('.audio__btn--playing')).toBeVisible();
});

test('a browser that wants another tap shows no failure', async ({
  phone,
  server,
}) => {
  const { mediaId } = await addMomentElsewhere(phone, 'bapple');
  server.failWith(fileOf(mediaId), 404);
  await openWithWorker(phone, '/feed');
  await launchOffline(phone, server);
  await playButton(phone).click();
  await expect(phone.getByText(NOT_HERE)).toBeVisible();
  server.forgetFaults();
  server.comeBack();
  await phone.evaluate(() => window.dispatchEvent(new Event('online')));
  await expectKeptMoments(phone, [mediaId]);

  await phone.evaluate(() => {
    const { play } = HTMLMediaElement.prototype;
    let address: string | null = null;
    HTMLMediaElement.prototype.play = function () {
      if (address !== null) {
        this.src = address;
        return play.call(this);
      }
      address = this.src;
      this.removeAttribute('src');
      return Promise.reject(new DOMException('tap', 'NotAllowedError'));
    };
  });
  await playButton(phone).click();
  await phone.waitForTimeout(3500);
  await expect(phone.locator('.audio__failed')).toHaveCount(0);
  await playButton(phone).click();
  await expectPlaying(phone, FROM_DEVICE);
});

test('a player that was left starts no sound', async ({ phone, server }) => {
  const { entryId } = await addMomentElsewhere(phone, 'bapple');
  server.delay(/^\/api\/media\/status/, 20_000);
  await openWithWorker(phone, '/feed');
  server.delay(new RegExp(`^/api/entries/${entryId}`), 1500);
  const entryRequest = new RegExp(`/api/entries/${entryId}`);
  const asked = server.countRequests(entryRequest);
  await playButton(phone).click();
  await expect
    .poll(() => server.countRequests(entryRequest))
    .toBeGreaterThan(asked);
  await openInApp(phone, '/profile');
  await phone.waitForTimeout(2500);
  expect(await countPlayers(phone)).toBe(0);
});
