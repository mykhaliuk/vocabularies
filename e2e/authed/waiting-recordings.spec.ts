import {
  clickUntil,
  countRefusedFiles,
  expect,
  fillDevice,
  openInApp,
  uniqueEmail,
} from './fixtures';
import {
  CLIP,
  FROM_DEVICE,
  SPIKE,
  TONE,
  attachElsewhere,
  expectPlaying,
  grantPremium,
  momentOf,
  watchPlayers,
} from './moments';
import {
  AFTER_THE_LIMIT,
  announce,
  expectSignIn,
  launchFromHomeScreen,
  launchOffline,
  openNewLink,
  openWithWorker,
  sessionCookie,
  signInByCode,
  test,
} from './unreliable-app';
import { HAS_BUCKET } from './unreliable-server';
import {
  CREATION,
  WORDS_WAIT,
  accountOf,
  card,
  endSessionOnServer,
  expectEmptyOutbox,
  expectOnServer,
  itemsInOutbox,
  keep,
  listOnServer,
  pressSignOut,
  wordsOnServer,
  write,
} from './waiting';
import type { UnreliableServer } from './unreliable-app';
import type { Page } from '@playwright/test';

test.skip(!HAS_BUCKET, 'needs the local bucket');

type MomentFile = typeof TONE;

const ATTACH = /^\/api\/entries\/[^/]+\/media$/;
const CONFIRM = /^\/api\/media\/confirm$/;
const FILE = /\/original\.\w+\?/;
const PUT = /^PUT .*\/original\./;
const ATTACH_REQUEST = /^POST \/api\/entries\/[^/]+\/media$/;
const CONFIRM_REQUEST = /^POST \/api\/media\/confirm$/;
const WAITS = 'the recording waits to send';
const NOT_SENT = "the recording wasn't sent";
const READY_LIMIT = { timeout: 30_000 };

const HIDDEN_VIDEO = {
  name: 'hidden.m4a',
  mimeType: 'audio/mp4',
  buffer: CLIP.buffer,
};

const pick = (page: Page, file: MomentFile) =>
  page.locator('.compose input[type="file"]').setInputFiles(file);

const speak = async (page: Page, word: string, file: MomentFile = TONE) => {
  const sheet = await write(page, word);
  await pick(page, file);
  await expect(page.locator('.attach__name')).toHaveText(file.name);
  await sheet.getByRole('button', { name: /^keep$/i }).click();
  return sheet;
};

const keepSpoken = async (page: Page, word: string, file?: MomentFile) =>
  expect(await speak(page, word, file)).toBeHidden();

const filesOnDevice = (page: Page) =>
  page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.addEventListener('success', () => resolve(request.result));
        request.addEventListener('error', () => reject(request.error));
      });
    const database = await settle(indexedDB.open('vocabu-outbox'));
    const count = await settle(
      database.transaction('files').objectStore('files').count(),
    );
    database.close();
    return count;
  });

const expectNoFile = (page: Page) =>
  expect.poll(() => filesOnDevice(page), READY_LIMIT).toBe(0);

const statesOf = async (page: Page) =>
  (await itemsInOutbox(page)).map(({ state }) => state);

const expectState = (page: Page, state: string) =>
  expect.poll(() => statesOf(page), AFTER_THE_LIMIT).toEqual([state]);

const wordOnServer = async (page: Page, word: string) => {
  const found = (await listOnServer(page)).find((one) => one.word === word);
  if (!found) throw new Error(`the server has no word ${word}`);
  return found;
};

const expectReady = (page: Page, word: string) =>
  expect
    .poll(
      async () =>
        (await listOnServer(page)).find((one) => one.word === word)?.media
          ?.status,
      READY_LIMIT,
    )
    .toBe('ready');

const play = (page: Page, word: string) =>
  card(page, word).getByRole('button', { name: 'play', exact: true }).click();

const expectSeen = (server: UnreliableServer, request: RegExp, times = 1) =>
  expect
    .poll(() => server.countRequests(request), AFTER_THE_LIMIT)
    .toBeGreaterThanOrEqual(times);

const waitingMediaId = async (page: Page) => {
  const [item] = (await itemsInOutbox(page)) as unknown as {
    recording: { mediaId: string };
  }[];
  if (!item) throw new Error('the device has no waiting recording');
  return item.recording.mediaId;
};

const goOnline = async (page: Page, server: UnreliableServer) => {
  server.comeBack();
  await announce(page, 'online');
};

const openEdit = async (page: Page) => {
  const menu = page.locator('.actions__menu');
  await clickUntil(page.getByRole('button', { name: /more actions/i }), () =>
    expect(menu).toBeVisible({ timeout: 1000 }),
  );
  await page.getByRole('menuitem', { name: /edit word/i }).click();
  await expect(page.locator('.compose--open')).toBeVisible();
};

const saveChanges = async (page: Page) => {
  await page.getByRole('button', { name: /save changes/i }).click();
};

const keepWithStuckRecording = async (
  page: Page,
  server: UnreliableServer,
  word: string,
) => {
  await accountOf(page);
  server.failWith(ATTACH, 503);
  await keepSpoken(page, word);
  await expectOnServer(page, [word]);
  await expectSeen(server, ATTACH_REQUEST);
  await expect(card(page, word).getByText(WAITS)).toBeVisible();
  return (await wordOnServer(page, word)).id;
};

test.describe('keeping a word with a recording without a network', () => {
  test('it plays at once and after a restart, and becomes ready later', async ({
    app,
    server,
  }) => {
    await watchPlayers(app);
    await openWithWorker(app, '/feed');
    await accountOf(app);
    server.goDown();
    await keepSpoken(app, 'bapple');
    await play(app, 'bapple');
    await expectPlaying(app, FROM_DEVICE);

    await launchOffline(app, server);
    await play(app, 'bapple');
    await expectPlaying(app, FROM_DEVICE);

    await goOnline(app, server);
    await expectReady(app, 'bapple');
    await expectNoFile(app);
    await expectEmptyOutbox(app);
    await expect(card(app, 'bapple').locator('.audio')).toBeVisible();
    await expect(app.getByText(WAITS)).toHaveCount(0);
  });

  test('a video plays from the device too', async ({ app, server }) => {
    await grantPremium(await accountOf(app));
    await watchPlayers(app);
    await openWithWorker(app, '/feed');
    server.goDown();
    await keepSpoken(app, 'bapple', CLIP);

    await card(app, 'bapple')
      .getByRole('button', { name: 'play video' })
      .click();
    await expectPlaying(app, FROM_DEVICE);

    await goOnline(app, server);
    await expectReady(app, 'bapple');
  });
});

test.describe('sending', () => {
  test('a sound that plays goes on while the recording becomes ready', async ({
    app,
    server,
  }) => {
    await watchPlayers(app);
    await openWithWorker(app, '/feed');
    const releaseConfirm = server.hold(CONFIRM, 'POST');
    await keepSpoken(app, 'bapple', SPIKE);
    await play(app, 'bapple');
    await expectPlaying(app, FROM_DEVICE);
    await app.evaluate(() => {
      const { players } = window as unknown as {
        players: { element: HTMLMediaElement }[];
      };
      const element = players.at(-1)?.element;
      if (element) element.loop = true;
    });
    await expectSeen(server, CONFIRM_REQUEST);
    releaseConfirm();

    await expectReady(app, 'bapple');
    await expectNoFile(app);

    await expect(
      card(app, 'bapple').getByRole('button', { name: 'pause' }),
    ).toBeVisible();
    const readPlayback = () =>
      app.evaluate(() => {
        const { players } = window as unknown as {
          players: { element: HTMLMediaElement }[];
        };
        const { paused, currentTime } = players.at(-1)?.element ?? {};
        return { paused, currentTime };
      });
    const before = await readPlayback();
    await expect
      .poll(async () => (await readPlayback()).currentTime)
      .not.toBe(before.currentTime);
    expect((await readPlayback()).paused).toBe(false);
  });

  test('the card shows how much is sent, and other words go first', async ({
    app,
    server,
  }) => {
    const releaseFile = server.hold(FILE, 'PUT');
    await keepSpoken(app, 'slow');
    await expect(
      card(app, 'slow').getByText(/sending the recording… \d+%/),
    ).toBeVisible();

    await keep(app, 'other');
    await expectOnServer(app, ['other', 'slow']);
    await expect(card(app, 'other')).toBeVisible();
    await expectState(app, 'recording-waiting');
    releaseFile();
    await expectReady(app, 'slow');
  });

  test('an upload that breaks off is sent again', async ({ app, server }) => {
    server.hold(FILE, 'PUT');
    await keepSpoken(app, 'bapple');
    await expectSeen(server, PUT);
    server.goDown();
    server.forgetFaults();
    await expect(card(app, 'bapple').getByText(WAITS)).toBeVisible();
    const putsBefore = server.countRequests(PUT);

    await goOnline(app, server);

    await expectReady(app, 'bapple');
    expect(server.countRequests(PUT) - putsBefore).toBe(1);
  });

  test('a good network sends the file once and leaves no mark', async ({
    app,
    server,
  }) => {
    await keepSpoken(app, 'bapple');
    await expectReady(app, 'bapple');

    await expect(card(app, 'bapple')).toHaveCount(1);
    await expect(app.locator('.mark')).toHaveCount(0);
    expect(server.countRequests(PUT)).toBe(1);
  });

  test('the open screen of the word becomes ready by itself', async ({
    app,
    server,
  }) => {
    const releaseFile = server.hold(FILE, 'PUT');
    await keepSpoken(app, 'bapple');
    await expectOnServer(app, ['bapple']);
    await openInApp(app, `/entries/${(await wordOnServer(app, 'bapple')).id}`);
    await expect(app.locator('.detail .mark')).toBeVisible();
    releaseFile();

    await expectReady(app, 'bapple');

    await expect(app.locator('.detail .mark')).toHaveCount(0, READY_LIMIT);
    await expect(app.locator('.detail .audio')).toBeVisible();
    await expectNoFile(app);
  });

  test('a file that the server cannot process says so', async ({ app }) => {
    await keepSpoken(app, 'bapple', HIDDEN_VIDEO);

    await expect(
      card(app, 'bapple').getByText("couldn't process this one"),
    ).toBeVisible(READY_LIMIT);
    await expectNoFile(app);
  });
});

test.describe('exactly once', () => {
  for (const [step, pattern, putsLeft] of [
    ['attach', ATTACH, 1],
    ['confirm', CONFIRM, 0],
  ] as const) {
    test(`a lost answer to the ${step} gives one word and one recording`, async ({
      app,
      server,
    }) => {
      server.loseAnswer(pattern);
      await keepSpoken(app, 'bapple');
      await expect
        .poll(() => server.countLostAnswers(), AFTER_THE_LIMIT)
        .toBeGreaterThan(0);
      server.forgetFaults();
      const putsBefore = server.countRequests(PUT);
      await announce(app, 'online');

      await expectReady(app, 'bapple');
      expect(await wordsOnServer(app)).toEqual(['bapple']);
      const putsAfter = server.countRequests(PUT) - putsBefore;
      expect(putsAfter).toBe(putsLeft);
    });
  }

  test('an app that is closed before the confirm sends no file again', async ({
    app,
    server,
  }) => {
    server.failWith(CONFIRM, 503);
    await keepSpoken(app, 'bapple');
    await expectSeen(server, CONFIRM_REQUEST);
    server.forgetFaults();
    await launchFromHomeScreen(app);

    await expectReady(app, 'bapple');
    expect(server.countRequests(PUT)).toBe(1);
  });

  test('two tabs give one recording', async ({ app, server }) => {
    await accountOf(app);
    server.goDown();
    await keepSpoken(app, 'bapple');
    server.comeBack();
    const releaseFile = server.hold(FILE, 'PUT');
    const otherTab = await app.context().newPage();
    await otherTab.goto('/feed');
    await announce(app, 'online');
    await expectSeen(server, PUT, 2);
    releaseFile();

    await expectReady(app, 'bapple');
    await expectEmptyOutbox(app);
    expect(await wordsOnServer(app)).toEqual(['bapple']);
    for (const page of [app, otherTab]) {
      await expect(card(page, 'bapple').locator('.audio')).toBeVisible();
    }
  });
});

test.describe('a refusal', () => {
  test('a video without the right keeps the word and says why', async ({
    app,
  }) => {
    await accountOf(app);
    await keepSpoken(app, 'bapple', CLIP);

    const refused = card(app, 'bapple');
    await expect(refused.getByText(NOT_SENT)).toBeVisible(AFTER_THE_LIMIT);
    await expect(refused.getByText('videos are part of premium')).toBeVisible();
    await refused.getByRole('button', { name: 'remove the recording' }).click();

    await expect(refused.getByText(NOT_SENT)).toHaveCount(0);
    await expectNoFile(app);
    expect(await wordsOnServer(app)).toEqual(['bapple']);
  });

  test('a refused video is sent after another try', async ({ app }) => {
    const email = await accountOf(app);
    await keepSpoken(app, 'bapple', CLIP);
    const refused = card(app, 'bapple');
    await expect(refused.getByText(NOT_SENT)).toBeVisible(AFTER_THE_LIMIT);
    await grantPremium(email);

    await refused.getByRole('button', { name: 'try again' }).click();

    await expectReady(app, 'bapple');
    await expect(refused.getByText(NOT_SENT)).toHaveCount(0);
  });

  test('a refused video is tried again at the next start', async ({ app }) => {
    const email = await accountOf(app);
    await keepSpoken(app, 'bapple', CLIP);
    await expect(card(app, 'bapple').getByText(NOT_SENT)).toBeVisible(
      AFTER_THE_LIMIT,
    );
    await grantPremium(email);

    await launchFromHomeScreen(app);

    await expectReady(app, 'bapple');
  });

  test('a recording from another device stays, and the waiting one is reported', async ({
    app,
    server,
  }) => {
    const id = await keepWithStuckRecording(app, server, 'bapple');
    const elsewhere = await attachElsewhere(app, id);
    server.forgetFaults();
    await announce(app, 'online');

    await expect(
      card(app, 'bapple').getByText('already has another recording'),
    ).toBeVisible(AFTER_THE_LIMIT);
    expect(await momentOf(app, id)).toBe(elsewhere);
    expect(await filesOnDevice(app)).toBe(1);
  });
});

test.describe('changing the word while its recording waits', () => {
  test('a deletion during the upload stops it', async ({ app, server }) => {
    server.hold(FILE, 'PUT');
    await keepSpoken(app, 'bapple');
    await expectOnServer(app, ['bapple']);
    await openInApp(app, `/entries/${(await wordOnServer(app, 'bapple')).id}`);
    await expectSeen(server, PUT);
    const stopped = app.waitForEvent(
      'requestfailed',
      (request) => request.method() === 'PUT',
    );
    await clickUntil(app.getByRole('button', { name: /more actions/i }), () =>
      expect(app.locator('.actions__menu')).toBeVisible({ timeout: 1000 }),
    );
    await app.getByRole('menuitem', { name: /^delete/i }).click();
    await app.getByRole('button', { name: 'Delete word' }).click();
    await stopped;

    await expect(app).toHaveURL(/\/feed$/);
    await expectNoFile(app);
    await expectOnServer(app, []);
    expect(server.countRequests(CONFIRM_REQUEST)).toBe(0);
  });

  test('a removal without a network survives a restart and does not come back', async ({
    app,
    server,
  }) => {
    server.failWith(CONFIRM, 503);
    await keepSpoken(app, 'bapple');
    await expectSeen(server, CONFIRM_REQUEST);
    const { id } = await wordOnServer(app, 'bapple');
    await openInApp(app, `/entries/${id}`);
    server.goDown();
    server.forgetFaults();
    await openEdit(app);
    await app.locator('.attach__remove').click();
    await saveChanges(app);
    await expect(app.locator('.compose--open')).toBeHidden();
    const moment = app.locator('.media-block');
    await expect(moment).toHaveCount(0);

    await launchOffline(app, server);
    await expect(card(app, 'bapple')).toBeVisible();
    await expect(moment).toHaveCount(0);
    expect(await filesOnDevice(app)).toBe(0);

    await goOnline(app, server);
    await expect.poll(() => momentOf(app, id), AFTER_THE_LIMIT).toBeNull();
    await expect(moment).toHaveCount(0);
    expect(server.countRequests(PUT)).toBe(1);
  });

  test('a replacement takes the place of the waiting one', async ({
    app,
    server,
  }) => {
    const id = await keepWithStuckRecording(app, server, 'bapple');
    const waiting = await waitingMediaId(app);
    await openInApp(app, `/entries/${id}`);
    await openEdit(app);
    server.forgetFaults();
    await pick(app, SPIKE);
    await saveChanges(app);
    await expect(app.locator('.compose--open')).toBeHidden(READY_LIMIT);

    await expectEmptyOutbox(app);
    await expectReady(app, 'bapple');
    expect(await momentOf(app, id)).not.toBe(waiting);
    await expect(app.locator('.detail .audio')).toBeVisible();
    await expect(app.locator('.detail .mark')).toHaveCount(0);
  });

  test('a replacement that fails leaves the first one, which is sent', async ({
    app,
    server,
  }) => {
    const id = await keepWithStuckRecording(app, server, 'bapple');
    const waiting = await waitingMediaId(app);
    await openInApp(app, `/entries/${id}`);
    await openEdit(app);
    server.forgetFaults();
    server.failWith(FILE, 503);
    await pick(app, SPIKE);
    await saveChanges(app);
    await expect(app.getByText("couldn't upload that")).toBeVisible(
      AFTER_THE_LIMIT,
    );
    await app.getByRole('button', { name: /^cancel$/i }).click();
    await app.getByRole('button', { name: /^discard/i }).click();
    server.forgetFaults();
    await announce(app, 'online');

    await expectReady(app, 'bapple');
    expect(await momentOf(app, id)).toBe(waiting);
  });

  test('a word that is deleted on another device takes the file along', async ({
    app,
    server,
  }) => {
    const id = await keepWithStuckRecording(app, server, 'bapple');
    const deleted = await app.request.delete(`/api/entries/${id}`);
    expect(deleted.status()).toBe(204);
    server.forgetFaults();
    await announce(app, 'online');

    await expect(card(app, 'bapple')).toHaveCount(0, AFTER_THE_LIMIT);
    await expectEmptyOutbox(app);
    await expectNoFile(app);
  });
});

test.describe('sessions', () => {
  test('a recording of an expired session waits for its author alone', async ({
    app,
    browser,
    server,
  }) => {
    const email = await accountOf(app);
    server.goDown();
    await keepSpoken(app, 'secret');
    await endSessionOnServer(app);
    await goOnline(app, server);
    await expectSignIn(app);
    await expect(app.getByText(WORDS_WAIT)).toBeVisible();

    await launchFromHomeScreen(app);
    await expectSignIn(app);
    await signInByCode(app, browser, server, uniqueEmail('next'));
    await expect(app.getByText('no words yet')).toBeVisible();
    await expect(app.locator('.audio')).toHaveCount(0);
    await keep(app, 'theirs');
    await expectOnServer(app, ['theirs']);
    expect(await filesOnDevice(app)).toBe(1);

    await openNewLink(app, email);
    await expectReady(app, 'secret');
    await expect(card(app, 'secret').locator('.audio')).toBeVisible();
  });

  test('an account that changes during the upload gets nothing', async ({
    app,
    browser,
    server,
  }) => {
    const email = await accountOf(app);
    const other = await browser.newContext({ baseURL: server.origin });
    const stranger = await other.newPage();
    await openNewLink(stranger, uniqueEmail('stranger'));
    const cookie = await sessionCookie(stranger);
    const releaseFile = server.hold(FILE, 'PUT');
    await keepSpoken(app, 'secret');
    await expectSeen(server, PUT);
    await app.context().addCookies([
      {
        name: 'vocabu_session',
        value: cookie.slice(cookie.indexOf('=') + 1),
        url: server.origin,
      },
    ]);
    const refused = app.waitForResponse(
      (answer) =>
        answer.url().endsWith('/api/media/confirm') && answer.status() === 409,
    );
    releaseFile();
    await refused;

    expect(await wordsOnServer(stranger)).toEqual([]);
    expect(await filesOnDevice(app)).toBe(1);
    await other.close();

    await openNewLink(app, email);
    await expectReady(app, 'secret');
  });

  test('sign-out counts a recording whose word is sent, and deletes on a yes', async ({
    app,
    server,
  }) => {
    const email = await accountOf(app);
    server.hold(FILE, 'PUT');
    await keepSpoken(app, 'bapple');
    await expectSeen(server, PUT);
    const { id } = await wordOnServer(app, 'bapple');
    await openInApp(app, '/profile');
    await pressSignOut(app);
    await expect(
      app.getByText('One word or recording was not sent'),
    ).toBeVisible(AFTER_THE_LIMIT);
    await app.getByRole('button', { name: 'Stay' }).click();
    expect(await filesOnDevice(app)).toBe(1);

    await pressSignOut(app);
    const stopped = app.waitForEvent(
      'requestfailed',
      (request) => request.method() === 'PUT',
    );
    await app
      .getByRole('button', { name: 'Sign out and delete' })
      .click(AFTER_THE_LIMIT);
    await stopped;
    await expect(app).toHaveURL(/:\d+\/$/, AFTER_THE_LIMIT);
    expect(await filesOnDevice(app)).toBe(0);

    await openNewLink(app, email);
    await expect(card(app, 'bapple')).toBeVisible();
    await expect.poll(() => momentOf(app, id), AFTER_THE_LIMIT).toBeNull();
    expect(server.countRequests(CONFIRM_REQUEST)).toBe(0);
  });

  test('a sent recording asks nothing and leaves with the session', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.failWith(/^\/api\/entries\?/, 503);
    await keepSpoken(app, 'bapple');
    await expectState(app, 'recording-sent');
    expect(await filesOnDevice(app)).toBe(1);
    await openInApp(app, '/profile');
    await pressSignOut(app);

    await expect(app).toHaveURL(/:\d+\/$/, AFTER_THE_LIMIT);
    expect(await filesOnDevice(app)).toBe(0);
    expect(await itemsInOutbox(app)).toEqual([]);
  });
});

test.describe('a device without room for the file', () => {
  test('sends it from the form', async ({ app }) => {
    await fillDevice(app);
    await openWithWorker(app, '/feed');
    const sheet = await speak(app, 'bapple');

    await expect(sheet).toBeHidden(AFTER_THE_LIMIT);
    expect(await countRefusedFiles(app)).toBeGreaterThan(0);
    await expect(card(app, 'bapple').locator('.audio')).toBeVisible(
      READY_LIMIT,
    );
    await expectReady(app, 'bapple');
    expect(await wordsOnServer(app)).toEqual(['bapple']);
  });

  test('says in the form that a video needs premium', async ({ app }) => {
    await fillDevice(app);
    await openWithWorker(app, '/feed');
    const sheet = await speak(app, 'bapple', CLIP);

    await expect(sheet.getByText("that one's a video")).toBeVisible(
      AFTER_THE_LIMIT,
    );
    await expect(
      sheet.getByRole('button', { name: /see premium/i }).first(),
    ).toBeVisible();
  });

  test('without a network keeps the form, and the word can go alone', async ({
    app,
    server,
  }) => {
    await fillDevice(app);
    await openWithWorker(app, '/feed');
    await accountOf(app);
    server.goDown();
    const sheet = await speak(app, 'bapple');

    await expect(sheet.getByText("doesn't fit on your phone")).toBeVisible(
      AFTER_THE_LIMIT,
    );
    await expect(app.locator('#compose-word')).toHaveValue('bapple');
    await sheet.getByRole('button', { name: 'remove', exact: true }).click();
    await sheet.getByRole('button', { name: /^keep$/i }).click();

    await expect(sheet).toBeHidden();
    await expect(card(app, 'bapple')).toHaveCount(1);
    await goOnline(app, server);
    await expectOnServer(app, ['bapple']);
  });

  test('a changed text after a failed upload gives one word', async ({
    app,
    server,
  }) => {
    await fillDevice(app);
    await openWithWorker(app, '/feed');
    await accountOf(app);
    server.failWith(FILE, 503);
    const sheet = await speak(app, 'bapple');
    await expect(sheet.getByText("couldn't upload that")).toBeVisible(
      AFTER_THE_LIMIT,
    );
    server.forgetFaults();
    await app.locator('#compose-word').fill('bopple');
    await sheet.getByRole('button', { name: /^keep$/i }).click();

    await expect(sheet).toBeHidden(AFTER_THE_LIMIT);
    await expectOnServer(app, ['bopple']);
    await expect(card(app, 'bapple')).toHaveCount(0);
  });

  const askToDiscard = async (page: Page) => {
    const question = page.locator('.discard--open');
    await clickUntil(page.getByRole('button', { name: /^cancel$/i }), () =>
      expect(question).toBeVisible({ timeout: 1000 }),
    );
    return question;
  };

  const discard = async (page: Page) => {
    await page.getByRole('button', { name: /^discard$/i }).click();
    await expect(page.locator('.compose--open')).toBeHidden();
  };

  test('a discard during the creation deletes the word that was created', async ({
    app,
    server,
  }) => {
    await fillDevice(app);
    await openWithWorker(app, '/feed');
    await accountOf(app);
    const releaseAnswer = server.holdAnswer(CREATION, 'POST');
    await speak(app, 'bapple');
    await expectOnServer(app, ['bapple']);

    await askToDiscard(app);
    await discard(app);
    releaseAnswer();

    await expectOnServer(app, []);
    expect(server.countRequests(PUT)).toBe(0);
  });

  test('a word that lands under the question waits for the answer', async ({
    app,
    server,
  }) => {
    await fillDevice(app);
    await openWithWorker(app, '/feed');
    await accountOf(app);
    const releaseFile = server.hold(FILE, 'PUT');
    await speak(app, 'bapple');
    await expectSeen(server, PUT);
    const question = await askToDiscard(app);
    const confirmed = app.waitForResponse((answer) =>
      answer.url().endsWith('/api/media/confirm'),
    );
    releaseFile();
    await confirmed;

    await expect(question).toBeVisible();
    await discard(app);

    await expectOnServer(app, []);
  });
});
