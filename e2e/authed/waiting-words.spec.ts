import {
  clickUntil,
  expect,
  openCompose,
  openInApp,
  readDevice,
  signIn,
  uniqueEmail,
} from './fixtures';
import {
  AFTER_THE_LIMIT,
  announce,
  cards,
  expectApp,
  expectSignIn,
  launchFromHomeScreen,
  launchOffline,
  openNewLink,
  openProfile,
  openWithWorker,
  sessionCookie,
  signInByCode,
  test,
} from './unreliable-app';
import { APP_ORIGIN } from './unreliable-server';
import type { UnreliableServer } from './unreliable-app';
import type { Page } from '@playwright/test';

const CREATION = /^\/api\/entries$/;
const WAITING = 'waiting to send';
const REFUSED = 'not sent';
const NO_WORDS = 'no words yet';
const STILL_HERE = 'not sent are still on this device';
const WORDS_WAIT = 'Words on this device wait to be sent';

const write = async (page: Page, word: string, gloss = '') => {
  const sheet = await openCompose(page);
  await page.locator('#compose-word').fill(word);
  await page.locator('#compose-gloss').fill(gloss);
  return sheet;
};

const keep = async (page: Page, word: string, gloss = '') => {
  const sheet = await write(page, word, gloss);
  await sheet.getByRole('button', { name: /^keep$/i }).click();
  await expect(sheet).toBeHidden();
};

const card = (page: Page, word: string) =>
  page.locator('.entry', { hasText: word });

const listOnServer = async (page: Page) => {
  const answer = await fetch(`${APP_ORIGIN}/api/entries`, {
    headers: { cookie: await sessionCookie(page) },
  });
  const { entries } = (await answer.json()) as {
    entries: { word: string; saidAt: string }[];
  };
  return entries;
};

const wordsOnServer = async (page: Page) =>
  (await listOnServer(page)).map(({ word }) => word);

const expectOnServer = (page: Page, words: string[]) =>
  expect.poll(() => wordsOnServer(page), AFTER_THE_LIMIT).toEqual(words);

const itemsInOutbox = (page: Page) =>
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

const expectEmptyOutbox = (page: Page) =>
  expect.poll(() => itemsInOutbox(page), AFTER_THE_LIMIT).toEqual([]);

const deleteWaiting = async (page: Page, word: string) => {
  await card(page, word).getByRole('button', { name: 'delete' }).click();
  await page.getByRole('button', { name: 'Delete word' }).click();
  await expect(card(page, word)).toHaveCount(0);
};

const endSessionOnServer = async (page: Page) => {
  const cookie = await sessionCookie(page);
  await fetch(`${APP_ORIGIN}/api/auth/logout`, {
    method: 'POST',
    headers: { cookie },
  });
};

const pressSignOut = async (page: Page) => {
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
};

const accountOf = async (page: Page) => {
  await expect.poll(async () => (await readDevice(page)).email).toBeTruthy();
  return (await readDevice(page)).email ?? '';
};

test.describe('keeping a word without a network', () => {
  test('the word is in the feed at once, and again after a restart', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.goDown();
    await keep(app, 'bapple', 'apple');

    await expect(cards(app)).toHaveCount(1);
    await expect(card(app, 'bapple')).toContainText('apple');
    await expect(card(app, 'bapple').getByText(WAITING)).toBeVisible();

    await launchOffline(app, server);
    await expect(card(app, 'bapple').getByText(WAITING)).toBeVisible();
  });

  test('all the words go out when the network returns', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.goDown();
    const words = ['one', 'two', 'three', 'four', 'five'];
    for (const word of words) await keep(app, word);

    server.comeBack();
    await announce(app, 'online');

    const newestFirst = words.toReversed();
    await expectOnServer(app, newestFirst);
    await expect(app.getByText(WAITING)).toHaveCount(0);
    await expect(cards(app)).toHaveText(newestFirst.map((w) => `“${w}”`));
    await expect
      .poll(() => readDevice(app))
      .toMatchObject({ words: newestFirst, isComplete: true });
    await expectEmptyOutbox(app);
  });

  test('a tap on a word that waits opens nothing', async ({ app, server }) => {
    await accountOf(app);
    server.goDown();
    await keep(app, 'bapple');

    await expect(card(app, 'bapple').getByRole('link')).toHaveCount(0);
    await cards(app).first().click();
    await app.waitForTimeout(300);

    await expect(app).toHaveURL(/\/feed$/);
    await expect(card(app, 'bapple')).toBeVisible();
  });

  test('a known speaker can be chosen, and the word keeps them and its day', async ({
    app,
    server,
  }) => {
    const made = await app.request.post('/api/speakers', {
      data: { name: 'Mira', rel: 'my daughter', birthday: '2024-09-10' },
    });
    const { speaker } = (await made.json()) as { speaker: { id: string } };
    await app.request.post('/api/entries', {
      data: { word: 'older', sid: speaker.id },
    });
    await openWithWorker(app, '/feed');
    await expect
      .poll(async () => (await readDevice(app)).words)
      .toHaveLength(1);
    server.goDown();
    await app.clock.setFixedTime(new Date('2026-04-08T10:00:00'));
    await write(app, 'bapple');
    await clickUntil(app.locator('.chips__chip', { hasText: 'Mira' }), () =>
      expect(app.locator('.chips__chip--active')).toBeVisible({
        timeout: 1000,
      }),
    );
    await app.getByRole('button', { name: /^keep$/i }).click();
    await expect(card(app, 'bapple')).toContainText(
      'Mira · my daughter · 18 mo',
    );

    await app.clock.setFixedTime(new Date('2026-04-11T10:00:00'));
    server.comeBack();
    await announce(app, 'online');

    await expectOnServer(app, ['bapple', 'older']);
    const [sent] = await listOnServer(app);
    expect(sent?.saidAt).toBe('2026-04-08');
    await expect(app.getByText(WAITING)).toHaveCount(0);
    await expect(card(app, 'bapple')).toContainText(
      'Mira · my daughter · 18 mo',
    );
  });

  test('the fields take no more than the server does', async ({ app }) => {
    await openCompose(app);
    for (const [field, limit] of [
      ['#compose-word', '200'],
      ['#compose-gloss', '500'],
      ['#compose-story', '5000'],
    ] as const) {
      await expect(app.locator(field)).toHaveAttribute('maxlength', limit);
    }
  });
});

const countCreations = (server: UnreliableServer) =>
  server.countRequests(/^POST \/api\/entries$/);

test.describe('sending', () => {
  test('a server that failed gets the word without any event', async ({
    app,
    server,
  }) => {
    await app.clock.install();
    await openWithWorker(app, '/feed');
    server.failWith(CREATION, 500);
    await keep(app, 'bapple');
    await expect.poll(() => countCreations(server)).toBe(1);
    server.forgetFaults();
    expect(await wordsOnServer(app)).toEqual([]);

    await app.clock.fastForward(30_000);

    await expectOnServer(app, ['bapple']);
    await expect(app.getByText(WAITING)).toHaveCount(0);
  });

  test('a return to the app sends the words', async ({ app, server }) => {
    await accountOf(app);
    server.goDown();
    await keep(app, 'bapple');
    server.comeBack();

    await app.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange')),
    );

    await expectOnServer(app, ['bapple']);
  });

  test('two tabs that send the same word at once make one', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.goDown();
    await keep(app, 'bapple');
    const sentBefore = countCreations(server);
    server.comeBack();
    server.delayAnswer(CREATION, 2000, 'POST');
    const otherTab = await app.context().newPage();
    await otherTab.goto('/feed');
    await announce(app, 'online');
    await expect
      .poll(() => countCreations(server) - sentBefore)
      .toBeGreaterThanOrEqual(2);

    await expectEmptyOutbox(app);
    expect(await wordsOnServer(app)).toEqual(['bapple']);
    for (const page of [app, otherTab]) {
      await expect(cards(page)).toHaveCount(1);
      await expect(page.getByText(WAITING)).toHaveCount(0);
    }
  });

  test('a refused word stays with its text and its two actions', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.goDown();
    await app.clock.setFixedTime(new Date(Date.now() + 9 * 86_400_000));
    await keep(app, 'from the future');
    server.comeBack();
    await announce(app, 'online');

    const refused = card(app, 'from the future');
    await expect(refused.getByText(REFUSED)).toBeVisible();
    const sentBefore = countCreations(server);
    await refused.getByRole('button', { name: 'try again' }).click();
    await expect.poll(() => countCreations(server)).toBe(sentBefore + 1);
    await expect(refused.getByText(REFUSED)).toBeVisible();
    await deleteWaiting(app, 'from the future');
  });

  test('a good network shows no mark and one card', async ({ app, server }) => {
    await accountOf(app);
    await openWithWorker(app, '/feed');
    server.delayAnswer(CREATION, 300, 'POST');
    await app.evaluate(() => {
      const seen = window as unknown as { marks: number; most: number };
      seen.marks = 0;
      seen.most = 0;
      const look = () => {
        const mark = document.querySelector('.entry__delivery');
        if (mark?.checkVisibility({ visibilityProperty: true }))
          seen.marks += 1;
        const count = document.querySelectorAll('.entry').length;
        seen.most = Math.max(seen.most, count);
        requestAnimationFrame(look);
      };
      look();
    });

    await keep(app, 'bapple');
    await expectEmptyOutbox(app);
    await app.waitForTimeout(500);

    await expect(cards(app)).toHaveCount(1);
    const seen = await app.evaluate(() => {
      const { marks, most } = window as unknown as {
        marks: number;
        most: number;
      };
      return { marks, most };
    });
    expect(seen).toEqual({ marks: 0, most: 1 });
  });

  test('a lost answer gives one word', async ({ app, server }) => {
    await accountOf(app);
    server.loseAnswer(CREATION);
    await keep(app, 'bapple');
    await expectOnServer(app, ['bapple']);
    await expect(card(app, 'bapple').getByText(WAITING)).toBeVisible();

    server.forgetFaults();
    await announce(app, 'online');

    await expectEmptyOutbox(app);
    expect(await wordsOnServer(app)).toEqual(['bapple']);
    await expect(cards(app)).toHaveCount(1);
  });
});

test.describe('deleting a word that waits', () => {
  test('it never reaches the server', async ({ app, server }) => {
    await accountOf(app);
    server.goDown();
    await keep(app, 'bapple');
    await deleteWaiting(app, 'bapple');
    await expect(app.getByText(NO_WORDS)).toBeVisible();

    const sentBefore = server.countRequests(/^DELETE /);
    server.comeBack();
    await launchFromHomeScreen(app);
    await expectApp(app, /\/feed$/);

    await expect
      .poll(() => server.countRequests(/^DELETE /))
      .toBeGreaterThan(sentBefore);
    await expect(app.getByText(NO_WORDS)).toBeVisible();
    expect(await wordsOnServer(app)).toEqual([]);
  });

  test('it leaves the server that had taken it, and it does not come back', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.loseAnswer(CREATION);
    await keep(app, 'bapple');
    await expectOnServer(app, ['bapple']);
    server.goDown();
    await deleteWaiting(app, 'bapple');
    server.forgetFaults();
    server.comeBack();
    await announce(app, 'online');

    await expectEmptyOutbox(app);
    await expectOnServer(app, []);
    await openWithWorker(app, '/feed');
    await expect(app.getByText(NO_WORDS)).toBeVisible();
  });

  test('a deleted word stays hidden while the server still has it', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.loseAnswer(CREATION);
    await keep(app, 'bapple');
    await expectOnServer(app, ['bapple']);
    server.failWith(/^\/api\/entries\/[^?]+$/, 500);
    await deleteWaiting(app, 'bapple');

    await openWithWorker(app, '/feed');

    await expect
      .poll(async () => (await readDevice(app)).words)
      .toHaveLength(1);
    await expect(card(app, 'bapple')).toHaveCount(0);
    expect(await wordsOnServer(app)).toEqual(['bapple']);
  });

  test('a deletion on the screen of the word ends its repeat too', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.loseAnswer(CREATION);
    await keep(app, 'bapple');
    await expectOnServer(app, ['bapple']);
    await openWithWorker(app, '/feed');
    await app.getByRole('link', { name: 'bapple' }).click();
    await clickUntil(app.getByRole('button', { name: /more actions/i }), () =>
      expect(app.locator('.actions__menu')).toBeVisible({ timeout: 1000 }),
    );
    await app.getByRole('menuitem', { name: /delete/i }).click();
    await app.getByRole('button', { name: 'Delete word' }).click();
    await expect(app).toHaveURL(/\/feed$/);

    server.forgetFaults();
    await announce(app, 'online');

    await expectEmptyOutbox(app);
    await expectOnServer(app, []);
    await expect(app.getByText(NO_WORDS)).toBeVisible();
  });

  test('a word that another tab already sent is deleted there too', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.goDown();
    await keep(app, 'bapple');
    const otherTab = await app.context().newPage();
    server.comeBack();
    await otherTab.goto('/feed');
    await expectEmptyOutbox(otherTab);
    await expect(card(app, 'bapple').getByText(WAITING)).toBeVisible();

    await deleteWaiting(app, 'bapple');

    await expectOnServer(app, []);
    await expect(app.getByText(NO_WORDS)).toBeVisible();
  });

  test('a deletion in one tab holds while another tab sends', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.goDown();
    await keep(app, 'bapple');
    const otherTab = await app.context().newPage();
    server.comeBack();
    server.delayAnswer(CREATION, 6000, 'POST');
    await otherTab.goto('/feed');
    await expectOnServer(app, ['bapple']);

    await deleteWaiting(app, 'bapple');

    await expectEmptyOutbox(app);
    await expectOnServer(app, []);
    await announce(otherTab, 'online');
    await expect(otherTab.getByText(NO_WORDS)).toBeVisible();
  });
});

test.describe('a session that ended', () => {
  test('the words come back with their author, with all the older ones', async ({
    app,
    server,
  }) => {
    const email = await accountOf(app);
    for (const word of ['old one', 'old two']) {
      await app.request.post('/api/entries', { data: { word } });
    }
    server.goDown();
    for (const word of ['a', 'b', 'c', 'd', 'e']) await keep(app, word);
    await endSessionOnServer(app);
    server.comeBack();
    await announce(app, 'online');

    await expectSignIn(app);
    await expect(app.getByText(WORDS_WAIT)).toBeVisible();

    await openNewLink(app, email);
    const all = ['e', 'd', 'c', 'b', 'a', 'old two', 'old one'];
    await expectOnServer(app, all);
    await expect
      .poll(() => readDevice(app), AFTER_THE_LIMIT)
      .toMatchObject({ words: all, isComplete: true });
    await expect(cards(app)).toHaveCount(7);
  });

  test('another person neither sees nor gets the words', async ({
    app,
    browser,
    server,
  }) => {
    const email = await accountOf(app);
    server.goDown();
    await keep(app, 'secret');
    await endSessionOnServer(app);
    server.comeBack();
    await announce(app, 'online');
    await expectSignIn(app);

    await launchFromHomeScreen(app);
    await expectSignIn(app);
    await app.evaluate(() => {
      (window as unknown as { isSamePage: boolean }).isSamePage = true;
    });

    await signInByCode(app, browser, server, uniqueEmail('next'));
    await expect(app.getByText(NO_WORDS)).toBeVisible();
    const readsBefore = server.countRequests(/^GET \/api\/entries\?/);
    await announce(app, 'online');
    await expect
      .poll(() => server.countRequests(/^GET \/api\/entries\?/))
      .toBeGreaterThan(readsBefore);
    expect(
      await app.evaluate(
        () => (window as unknown as { isSamePage?: boolean }).isSamePage,
      ),
    ).toBe(true);
    expect(await wordsOnServer(app)).toEqual([]);
    await expect(app.getByText('secret')).toHaveCount(0);

    await openNewLink(app, email);
    await expectOnServer(app, ['secret']);
    await expect(card(app, 'secret')).toBeVisible();
  });

  test('an account that changes just before the send gets nothing', async ({
    app,
    browser,
    server,
  }) => {
    await accountOf(app);
    server.goDown();
    await keep(app, 'secret');
    const context = await browser.newContext({ baseURL: APP_ORIGIN });
    const other = await context.newPage();
    await signIn(other);
    const cookie = await sessionCookie(other);
    await app.context().addCookies([
      {
        name: 'vocabu_session',
        value: cookie.slice(cookie.indexOf('=') + 1),
        url: server.origin,
      },
    ]);
    server.comeBack();
    server.failWith(/^\/api\/me$/, 500);
    server.failWith(/^\/api\/entries\?/, 500);
    const refused = app.waitForResponse(
      (answer) =>
        answer.request().method() === 'POST' && answer.status() === 409,
    );

    await announce(app, 'online');
    await refused;

    expect(await wordsOnServer(other)).toEqual([]);
    expect(await itemsInOutbox(app)).toMatchObject([
      { word: 'secret', state: 'waiting' },
    ]);
    await context.close();
  });

  test('a word that is kept after the session ended waits for its author', async ({
    app,
  }) => {
    const email = await accountOf(app);
    await endSessionOnServer(app);
    const sheet = await write(app, 'bapple');
    await expect
      .poll(() => app.evaluate(() => localStorage.getItem('vocabu-session')))
      .toBe('out');

    await sheet.getByRole('button', { name: /^keep$/i }).click();

    await expectSignIn(app);
    await expect(app.getByText(WORDS_WAIT)).toBeVisible();
    await openNewLink(app, email);
    await expectOnServer(app, ['bapple']);
  });

  test('a form that is open keeps its text', async ({ app, server }) => {
    const email = await accountOf(app);
    server.goDown();
    await keep(app, 'first');
    const sheet = await write(app, 'second');
    await endSessionOnServer(app);
    server.comeBack();
    await announce(app, 'online');
    await expect
      .poll(() => app.evaluate(() => localStorage.getItem('vocabu-session')))
      .toBe('out');

    await expect(app.locator('#compose-word')).toHaveValue('second');
    await sheet.getByRole('button', { name: /^keep$/i }).click();
    await expectSignIn(app);

    await openNewLink(app, email);
    await expectOnServer(app, ['second', 'first']);
  });
});

test.describe('signing out', () => {
  test('sends what waits and asks nothing with a network', async ({
    app,
    server,
  }) => {
    const email = await accountOf(app);
    server.goDown();
    await keep(app, 'bapple');
    await openInApp(app, '/profile');
    server.comeBack();
    await pressSignOut(app);

    await expect(app).toHaveURL(/:\d+\/$/, AFTER_THE_LIMIT);
    await expectEmptyOutbox(app);
    await openNewLink(app, email);
    await expect(card(app, 'bapple')).toBeVisible();
  });

  test('without a network it asks, and the person can stay', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.goDown();
    await keep(app, 'one');
    await keep(app, 'two');
    await openInApp(app, '/profile');
    await pressSignOut(app);

    await expect(app.getByText('2 words were not sent yet')).toBeVisible();
    await expect
      .poll(() =>
        app.evaluate(() => {
          const bottom = (selector: string) =>
            document.querySelector(selector)?.getBoundingClientRect();
          const question = bottom('.profile__unsent');
          const nav = bottom('.bottom-nav');
          return question && nav ? question.bottom <= nav.top : false;
        }),
      )
      .toBe(true);
    await app.getByRole('button', { name: 'Stay' }).click();
    await openInApp(app, '/feed');

    await expect(app.getByText(WAITING)).toHaveCount(2);
  });

  test('the words that the person gives up are never sent', async ({
    app,
    server,
  }) => {
    const email = await accountOf(app);
    server.goDown();
    await keep(app, 'bapple');
    await openInApp(app, '/profile');
    await pressSignOut(app);
    await app.getByRole('button', { name: 'Sign out and delete' }).click();
    await expect(app).toHaveURL(/:\d+\/$/);
    server.comeBack();
    await openNewLink(app, email);
    await expect(app.getByText(NO_WORDS)).toBeVisible();
    expect(await wordsOnServer(app)).toEqual([]);
  });

  test('words that cannot be removed are announced', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.goDown();
    await keep(app, 'bapple');
    await openInApp(app, '/profile');
    await pressSignOut(app);
    await app.evaluate(() => {
      const remove = IDBObjectStore.prototype.delete;
      IDBObjectStore.prototype.delete = function (key) {
        if (this.name === 'items') throw new Error('broken');
        return remove.call(this, key);
      };
    });
    await app.getByRole('button', { name: 'Sign out and delete' }).click();

    await expect(app).toHaveURL(/\/login/);
    await expect(app.getByText(STILL_HERE)).toBeVisible();
  });

  test('a session that was refused before does not hold the person', async ({
    app,
  }) => {
    await openProfile(app);
    await endSessionOnServer(app);
    const sheet = await openCompose(app);
    await expect
      .poll(() => app.evaluate(() => localStorage.getItem('vocabu-session')))
      .toBe('out');
    await sheet.getByRole('button', { name: /^cancel$/i }).click();
    await pressSignOut(app);

    await expectSignIn(app);
  });

  test('a session that is over does not hold the person', async ({
    app,
    server,
  }) => {
    await accountOf(app);
    server.goDown();
    await keep(app, 'bapple');
    await openInApp(app, '/profile');
    await endSessionOnServer(app);
    server.failWith(/^\/api\/(?:me$|entries\?)/, 500);
    server.comeBack();
    await pressSignOut(app);

    await expectSignIn(app);
    await expect(app.getByText(WORDS_WAIT)).toBeVisible();
  });
});

test.describe('a device that cannot keep a word', () => {
  const breakOutbox = (page: Page) =>
    page.addInitScript(() => {
      const { open } = IDBFactory.prototype;
      IDBFactory.prototype.open = function (name, version) {
        if (name === 'vocabu-outbox') throw new Error('blocked');
        return open.call(this, name, version);
      };
    });

  test('sends it directly', async ({ app }) => {
    await breakOutbox(app);
    await openWithWorker(app, '/feed');

    await keep(app, 'bapple');

    await expect(card(app, 'bapple')).toBeVisible();
    expect(await wordsOnServer(app)).toEqual(['bapple']);
  });

  test('says so without a network and holds the text', async ({
    app,
    server,
  }) => {
    await breakOutbox(app);
    await openWithWorker(app, '/feed');
    server.goDown();

    const sheet = await write(app, 'bapple');
    await sheet.getByRole('button', { name: /^keep$/i }).click();

    await expect(sheet.getByRole('alert')).toBeVisible(AFTER_THE_LIMIT);
    await expect(app.locator('#compose-word')).toHaveValue('bapple');
  });
});
