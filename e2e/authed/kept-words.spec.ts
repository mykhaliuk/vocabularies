import {
  clickUntil,
  expect,
  findMagicLink,
  readDevice,
  serverLogSize,
  settleDetailHydration,
  signIn,
  uniqueEmail,
  wordsOnDevice,
} from './fixtures';
import {
  AFTER_THE_LIMIT,
  NEVER_MS,
  askForLink,
  expectApp,
  expectSignIn,
  launchFromHomeScreen,
  navigation,
  openWithWorker,
  sessionCookie,
  signOut,
  signOutWithoutNetwork,
  test,
} from './unreliable-app';
import type { BrowserContext, Page } from '@playwright/test';

const FEED_REQUEST = /^\/api\/entries\?/;
const LATER_PAGES = /^\/api\/entries\?.*cursor=/;
const NO_WORDS = 'no words yet';
const NOT_LOADED = "we couldn't load your words just now.";
const THE_END = "that's every word for now.";
const ERASE_NOTE = 'vocabu-erase';

const createWord = async (
  page: Page,
  word: string,
  fields: Record<string, string> = {},
) => {
  const created = await page.request.post('/api/entries', {
    data: { word, ...fields },
  });
  expect(created.status()).toBe(201);
  const { entry } = (await created.json()) as { entry: { id: string } };
  return entry.id;
};

const createWords = async (page: Page, count: number) => {
  const words = Array.from({ length: count }, (_, index) => `word ${index}`);
  for (const word of words) await createWord(page, word, { story: `${word}!` });
  return words.reverse();
};

const expectKept = (page: Page, words: string[]) =>
  expect
    .poll(async () => {
      const { words: kept, isComplete } = await readDevice(page);
      return isComplete ? kept : null;
    }, AFTER_THE_LIMIT)
    .toEqual(words);

const cards = (page: Page) => page.locator('.entry__word');
const more = (page: Page) => page.getByRole('button', { name: 'show more' });

const showAll = async (page: Page) => {
  while (await more(page).isVisible()) {
    const shown = await cards(page).count();
    await more(page).click();
    await expect.poll(() => cards(page).count()).toBeGreaterThan(shown);
  }
};

const launchOffline = async (page: Page, server: { goDown: () => void }) => {
  server.goDown();
  await launchFromHomeScreen(page);
  await expectApp(page, /\/feed$/);
};

const announce = (page: Page, name: 'online') =>
  page.evaluate((event) => window.dispatchEvent(new Event(event)), name);

const openMenu = async (page: Page) => {
  const menu = page.locator('.actions__menu');
  await clickUntil(page.getByRole('button', { name: /more actions/i }), () =>
    expect(menu).toBeVisible({ timeout: 1000 }),
  );
};

const deleteOpenWord = async (page: Page) => {
  await openMenu(page);
  await page.getByRole('menuitem', { name: /delete/i }).click();
  await page.getByRole('button', { name: 'Delete word' }).click();
};

const pickDate = async (page: Page, date: string) => {
  const field = page.locator('.detail__date-field');
  await clickUntil(page.locator('.detail__said-body'), () =>
    expect(field).toBeVisible({ timeout: 1000 }),
  );
  await field.fill(date);
  await page.getByRole('button', { name: 'done' }).click();
};

const openNewLink = async (page: Page, email: string) => {
  const offset = await serverLogSize();
  await page.request.post('/api/auth/magic-link', { data: { email } });
  const link = new URL(await findMagicLink(email, offset));
  await page.goto(`${link.pathname}${link.search}`);
  await expect(page).toHaveURL(/\/feed$/);
};

// The first page of a device that has kept nothing yet.
const openNewDevice = async (
  context: BrowserContext,
  email: string,
): Promise<Page> => {
  const page = await context.newPage();
  await signIn(page, email);
  await openWithWorker(page, '/feed');
  return page;
};

test('all the words open without a network, also the ones never opened', async ({
  app,
  server,
}) => {
  const words = await createWords(app, 60);
  await openWithWorker(app, '/feed');
  await expectKept(app, words);
  expect(await app.evaluate(() => caches.has('vocabu-api'))).toBe(false);

  await launchOffline(app, server);
  await expect(cards(app).first()).toContainText('word 59');
  await showAll(app);

  await expect(app.getByText(THE_END)).toBeVisible();
  const shown = await cards(app).allInnerTexts();
  expect(shown.map((text) => text.replace(/[“”]/g, '').trim())).toEqual(words);
  await cards(app).last().click();
  await expect(app).toHaveURL(/\/entries\//);
  await expect(app.getByText('word 0!')).toBeVisible();
});

test('an interrupted copy says so and goes on with the network', async ({
  app,
  server,
}) => {
  const words = await createWords(app, 55);
  server.failWith(LATER_PAGES, 500);
  await openWithWorker(app, '/feed');
  await expect.poll(() => wordsOnDevice(app)).toHaveLength(50);

  await launchOffline(app, server);
  await expect(cards(app).first()).toBeVisible();
  for (const count of [40, 50]) {
    await more(app).click();
    await expect(cards(app)).toHaveCount(count);
  }
  await expect(app.getByText(THE_END)).toHaveCount(0);

  server.forgetFaults();
  server.comeBack();
  await announce(app, 'online');
  await expectKept(app, words);
});

test('a device without a copy does not say that there are no words', async ({
  browser,
  server,
}) => {
  server.failWith(FEED_REQUEST, 500);
  const context = await browser.newContext({ baseURL: server.origin });
  const page = await openNewDevice(context, uniqueEmail('new-device'));
  await createWord(page, 'bapple');

  await launchOffline(page, server);
  await expect(page.getByText(NOT_LOADED)).toBeVisible();
  await expect(page.getByText(NO_WORDS)).toHaveCount(0);

  server.forgetFaults();
  server.comeBack();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('bapple')).toBeVisible();
  await context.close();
});

test('kept words do not wait for the server', async ({ app, server }) => {
  const id = await createWord(app, 'bapple', { story: 'at breakfast' });
  await openWithWorker(app, '/feed');
  await expectKept(app, ['bapple']);
  server.delay(/^\/(?:feed|entries\/|api\/entries)/, NEVER_MS);

  await launchFromHomeScreen(app);

  await expect(app.getByText('bapple')).toBeVisible();
  await expect(app.getByText('loading your words…')).toHaveCount(0);
  await app.goto(`/entries/${id}`, { timeout: 15_000 });
  await expect(app.getByText('at breakfast')).toBeVisible();
  await expect(app.getByText('loading this word…')).toHaveCount(0);
});

const answerWithStatus = (page: Page, status: number, count = 1) => {
  let seen = 0;
  return page.waitForResponse((answer) => {
    if (answer.status() === status) seen += 1;
    return seen === count;
  });
};

test('a failing server leaves the kept words on the screen', async ({
  app,
  server,
}) => {
  await createWord(app, 'bapple', { story: 'at breakfast' });
  await openWithWorker(app, '/feed');
  await expectKept(app, ['bapple']);
  server.failWith(/^\/api\/entries/, 500);

  await navigation(app).getByRole('link', { name: 'Profile' }).click();
  await expect(app.getByRole('button', { name: 'Sign out' })).toBeVisible();
  const feedFailure = answerWithStatus(app, 500);
  await navigation(app).getByRole('link', { name: 'Feed' }).click();
  await feedFailure;
  const failureAfterRetry = answerWithStatus(app, 500, 2);
  await cards(app).first().click();
  await failureAfterRetry;

  await expect(app.getByText('at breakfast')).toBeVisible();
  await expect(
    app.getByText("we couldn't load this word just now."),
  ).toHaveCount(0);
});

test('a kept word that the server no longer has goes away', async ({
  app,
  server,
}) => {
  const id = await createWord(app, 'bapple');
  await openWithWorker(app, '/feed');
  await expectKept(app, ['bapple']);
  server.delayAnswer(/^\/api\/entries\//, 1000);
  await app.request.delete(`/api/entries/${id}`);

  await cards(app).first().click();

  await expect(app.getByRole('heading', { name: 'bapple' })).toBeVisible();
  await expect(app.getByText("this word isn't here any more.")).toBeVisible();
  await expect.poll(() => wordsOnDevice(app)).toEqual([]);
});

test('changes and deletions here hold without a network', async ({
  app,
  server,
}) => {
  await createWord(app, 'bapple');
  await createWord(app, 'gone');
  await openWithWorker(app, '/feed');
  await expectKept(app, ['gone', 'bapple']);
  // The next answer of the feed would also show both.
  server.failWith(FEED_REQUEST, 500);

  await cards(app).first().click();
  await deleteOpenWord(app);
  await expect(app).toHaveURL(/\/feed$/);
  await cards(app).first().click();
  await pickDate(app, '2025-04-08');
  await expect(app.getByText('8 Apr 2025')).toBeVisible();

  await launchOffline(app, server);
  await expect(cards(app)).toHaveCount(1);
  await cards(app).first().click();
  await expect(app.getByText('8 Apr 2025')).toBeVisible();
});

test('a word that is added here is on the device at once', async ({
  app,
  server,
}) => {
  await expectKept(app, []);
  server.failWith(FEED_REQUEST, 500);
  await clickUntil(app.locator('.bottom-nav__fab'), () =>
    expect(app.locator('.compose--open')).toBeVisible({ timeout: 1000 }),
  );
  await app.locator('.compose--open').getByRole('textbox').first().fill('new');
  await app
    .locator('.compose--open')
    .getByRole('button', { name: /^keep/i })
    .click();

  await expectKept(app, ['new']);
  await expect(cards(app)).toHaveCount(1);
});

test('a deletion on another device arrives at the next start', async ({
  app,
  server,
}) => {
  const id = await createWord(app, 'gone');
  await createWord(app, 'bapple');
  await openWithWorker(app, '/feed');
  await expectKept(app, ['bapple', 'gone']);
  await app.request.delete(`/api/entries/${id}`);

  await openWithWorker(app, '/profile');
  await expectKept(app, ['bapple']);

  await launchOffline(app, server);
  await expect(cards(app)).toHaveCount(1);
});

test('a return to the app after five minutes brings new words', async ({
  app,
}) => {
  await expectKept(app, []);
  await createWord(app, 'bapple');
  const comeBack = (minutes: number) =>
    app.evaluate((minutesAway) => {
      const now = Date.now.bind(Date);
      const back = now() + minutesAway * 60_000;
      Date.now = () => back;
      document.dispatchEvent(new Event('visibilitychange'));
      Date.now = now;
    }, minutes);

  await comeBack(4);
  await app.waitForTimeout(500);
  await expect(app.getByText('bapple')).toHaveCount(0);
  await comeBack(6);

  await expect(app.getByText('bapple')).toBeVisible();
});

test('a person without words is not asked for again and again', async ({
  app,
}) => {
  await expectKept(app, []);
  let requests = 0;
  app.on('request', (request) => {
    if (request.url().includes('/api/entries')) requests += 1;
  });

  await navigation(app).getByRole('link', { name: 'Profile' }).click();
  await navigation(app).getByRole('link', { name: 'Feed' }).click();
  await expect(app.getByText(NO_WORDS)).toBeVisible();
  await app.waitForTimeout(1500);

  expect(requests).toBe(1);
});

test('a late answer does not bring back a deleted word', async ({
  app,
  server,
}) => {
  await createWord(app, 'gone');
  await openWithWorker(app, '/feed');
  await expectKept(app, ['gone']);
  await cards(app).first().click();
  await settleDetailHydration(app);
  server.delayAnswer(FEED_REQUEST, 2000);
  const lateAnswer = app.waitForResponse(/\/api\/entries\?/);
  await announce(app, 'online');

  await deleteOpenWord(app);
  await expect(app).toHaveURL(/\/feed$/);
  await lateAnswer;

  await expectKept(app, []);
  await app.waitForTimeout(300);
  expect(await wordsOnDevice(app)).toEqual([]);
  await expect(app.getByText('gone')).toHaveCount(0);
});

test('a slow change does not bring back a deleted word', async ({
  app,
  server,
}) => {
  await createWord(app, 'gone');
  await openWithWorker(app, '/feed');
  await expectKept(app, ['gone']);
  await cards(app).first().click();
  await settleDetailHydration(app);
  server.delayAnswer(/^\/api\/entries\//, 2000, 'PATCH');
  const lateAnswer = app.waitForResponse(
    (answer) => answer.request().method() === 'PATCH',
  );

  await pickDate(app, '2025-04-08');
  await deleteOpenWord(app);
  await expect(app).toHaveURL(/\/feed$/);
  await lateAnswer;
  await app.waitForTimeout(300);

  expect(await wordsOnDevice(app)).toEqual([]);
});

test('a slow read of a word does not undo a new date', async ({
  app,
  server,
}) => {
  await createWord(app, 'bapple');
  await openWithWorker(app, '/feed');
  await expectKept(app, ['bapple']);
  server.delayAnswer(/^\/api\/entries\//, 2000, 'GET');
  const lateAnswer = app.waitForResponse(
    (answer) =>
      answer.request().method() === 'GET' &&
      answer.url().includes('/api/entries/'),
  );

  await cards(app).first().click();
  await pickDate(app, '2025-04-08');
  await expect(app.getByText('8 Apr 2025')).toBeVisible();
  await lateAnswer;
  await app.waitForTimeout(300);

  await expect(app.getByText('8 Apr 2025')).toBeVisible();
});

test('a sign-out during the copy leaves nothing, also from another tab', async ({
  app,
  server,
}) => {
  await createWords(app, 55);
  server.delayAnswer(LATER_PAGES, 2000);
  await openWithWorker(app, '/feed');
  await expect.poll(() => wordsOnDevice(app)).toHaveLength(50);
  const otherTab = await app.context().newPage();

  await signOut(otherTab);
  await app.waitForTimeout(2500);

  expect(await readDevice(otherTab)).toMatchObject({ words: [], email: null });
});

test('the next person does not see words that could not be erased', async ({
  app,
  server,
}) => {
  await createWord(app, 'secret');
  await openWithWorker(app, '/feed');
  await expectKept(app, ['secret']);
  await app.addInitScript(() => {
    if (localStorage.getItem('test-allows-erase')) return;
    IDBObjectStore.prototype.clear = () => {
      throw new DOMException('broken', 'UnknownError');
    };
  });

  await signOut(app);
  expect(await wordsOnDevice(app)).toEqual(['secret']);
  await openNewLink(app, uniqueEmail('next'));
  await expect(app.getByText(NO_WORDS)).toBeVisible();
  await createWord(app, 'mine');
  await announce(app, 'online');
  await expect(app.getByText('mine')).toBeVisible();

  await launchOffline(app, server);
  await expect(app.getByText(NOT_LOADED)).toBeVisible();
  await expect(app.getByText('secret')).toHaveCount(0);

  server.comeBack();
  await app.evaluate(() => localStorage.setItem('test-allows-erase', '1'));
  await openWithWorker(app, '/feed');
  await expectKept(app, ['mine']);
  expect(
    await app.evaluate((note) => localStorage.getItem(note), ERASE_NOTE),
  ).toBeNull();
});

test('the next person who signs in by code sees only their own words', async ({
  app,
  browser,
  server,
}) => {
  await createWord(app, 'secret');
  await openWithWorker(app, '/feed');
  await expectKept(app, ['secret']);
  // In the page and not at a load: a load would repair it.
  const breakErase = () =>
    app.evaluate(() => {
      IDBObjectStore.prototype.clear = () => {
        throw new DOMException('broken', 'UnknownError');
      };
    });
  await breakErase();
  await signOut(app);
  const email = uniqueEmail('by-code');
  const offset = await serverLogSize();
  await launchFromHomeScreen(app);
  await expectSignIn(app);
  await breakErase();
  await askForLink(app, email);
  const link = new URL(await findMagicLink(email, offset));
  const context = await browser.newContext({ baseURL: server.origin });
  const mailbox = await context.newPage();
  await mailbox.goto(`${link.pathname}${link.search}`);
  const code = await mailbox.getByRole('status').innerText();
  await context.close();

  await app.getByLabel('Confirmation code').fill(code.trim());
  await app.getByRole('button', { name: 'Confirm' }).click();

  await expectApp(app, /\/feed$/);
  await expect(app.getByText(NO_WORDS)).toBeVisible();
  await expect(app.getByText('secret')).toHaveCount(0);
  await expect.poll(async () => (await readDevice(app)).words).toEqual([]);
});

test('another account in the answer replaces the kept words', async ({
  app,
  browser,
  server,
}) => {
  await createWord(app, 'secret');
  await openWithWorker(app, '/feed');
  await expectKept(app, ['secret']);
  const email = uniqueEmail('other');
  const context = await browser.newContext({ baseURL: server.origin });
  const other = await context.newPage();
  await signIn(other, email);
  await createWord(other, 'mine');
  const cookie = await sessionCookie(other);
  await context.close();

  await app.context().addCookies([
    {
      name: 'vocabu_session',
      value: cookie.slice(cookie.indexOf('=') + 1),
      url: server.origin,
    },
  ]);
  await openWithWorker(app, '/feed');

  await expectKept(app, ['mine']);
  expect((await readDevice(app)).email).toBe(email);
  await expect(app.getByText('secret')).toHaveCount(0);
});

const STORAGE_FAULTS = {
  'is blocked': () => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
  },
  'never answers': () => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...options) {
      const request = open.apply(this, options);
      request.addEventListener = () => {};
      return request;
    };
  },
  'is full': () => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  },
};

for (const [name, breakStorage] of Object.entries(STORAGE_FAULTS)) {
  test(`the app works with a network when storage ${name}`, async ({
    browser,
    server,
  }) => {
    const context = await browser.newContext({ baseURL: server.origin });
    await context.addInitScript(breakStorage);
    const page = await openNewDevice(context, uniqueEmail('no-storage'));
    await createWord(page, 'bapple');

    await navigation(page).getByRole('link', { name: 'Profile' }).click();
    await navigation(page).getByRole('link', { name: 'Feed' }).click();
    await expect(cards(page)).toHaveCount(1, AFTER_THE_LIMIT);
    await cards(page).first().click();
    await pickDate(page, '2025-04-08');
    await expect(page.getByText('8 Apr 2025')).toBeVisible();
    await deleteOpenWord(page);

    await expect(page.getByText(NO_WORDS)).toBeVisible();
    await context.close();
  });
}

test('the profile opens without a network, with a new name', async ({
  app,
  server,
}) => {
  await openWithWorker(app, '/profile');
  await expect.poll(async () => (await readDevice(app)).email).toBeTruthy();
  await app.getByRole('button', { name: 'Edit name' }).click();
  await app.getByRole('textbox').fill('Mira');
  await app.getByRole('button', { name: 'Save' }).click();
  await expect(app.getByText('Mira')).toBeVisible();
  const { email } = await readDevice(app);

  server.goDown();
  await app.goto('/profile');

  await expect(app.getByText('Mira')).toBeVisible();
  await expect(app.getByText(String(email))).toBeVisible();
  await expect(app.getByText("We couldn't load your profile")).toHaveCount(0);
});

test('a deletion holds also when the disk is full', async ({ app, server }) => {
  await createWord(app, 'gone');
  await openWithWorker(app, '/feed');
  await expectKept(app, ['gone']);
  await cards(app).first().click();
  await app.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });

  await deleteOpenWord(app);
  await expect(app.getByText(NO_WORDS)).toBeVisible();

  await launchOffline(app, server);
  await expect(navigation(app)).toBeVisible();
  await app.waitForTimeout(500);
  await expect(app.getByText('gone')).toHaveCount(0);
});

test('the network is noticed after a visit to a word', async ({ app }) => {
  await createWord(app, 'bapple');
  await openWithWorker(app, '/feed');
  await expectKept(app, ['bapple']);
  await cards(app).first().click();
  await settleDetailHydration(app);
  await createWord(app, 'new');

  await announce(app, 'online');

  await expectKept(app, ['new', 'bapple']);
});

test('words that the server rendered stay when more are asked for', async ({
  app,
  server,
}) => {
  await createWords(app, 45);
  server.failWith(/^\/api\/entries\?(?!.*cursor=)/, 500);
  const context = app.context();
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase('vocabu'));
  await app.close();
  await page.goto('/feed');
  await expect(cards(page)).toHaveCount(20);

  await clickUntil(more(page), () =>
    expect(cards(page)).not.toHaveCount(20, { timeout: 1500 }),
  );

  await expect(cards(page).first()).toContainText('word 44');
  await expect(cards(page).last()).toContainText('word 0');
  await expect(page.getByText(THE_END)).toBeVisible();
});

test('an old copy does not replace newer words from the server', async ({
  app,
  server,
}) => {
  await createWord(app, 'old');
  await openWithWorker(app, '/feed');
  await expectKept(app, ['old']);
  await createWord(app, 'newer');
  server.failWith(FEED_REQUEST, 500);
  await app.goto('/feed');
  await expect(cards(app)).toHaveCount(2);

  await clickUntil(app.locator('.bottom-nav__fab'), () =>
    expect(app.locator('.compose--open')).toBeVisible({ timeout: 1000 }),
  );
  await app.locator('.compose--open').getByRole('textbox').first().fill('new');
  await app
    .locator('.compose--open')
    .getByRole('button', { name: /^keep/i })
    .click();

  await expect(cards(app)).toHaveCount(3);
  await expect(app.getByText('newer')).toBeVisible();
});

test('a session that ended closes the feed at "show more"', async ({
  app,
  server,
}) => {
  await createWords(app, 55);
  server.failWith(LATER_PAGES, 500);
  await openWithWorker(app, '/feed');
  await expect.poll(() => wordsOnDevice(app)).toHaveLength(50);
  server.forgetFaults();
  await app.context().clearCookies({ name: 'vocabu_session' });

  await more(app).click();

  await expect(app).toHaveURL(/\/login$/);
  expect(await wordsOnDevice(app)).toEqual([]);
});

test('a device that knows no session asks before it gives up', async ({
  app,
  server,
}) => {
  await createWord(app, 'bapple');
  await openWithWorker(app, '/feed');
  await app.evaluate(() => localStorage.clear());
  server.delay(/^\/feed$/, NEVER_MS);
  server.failWith(/^\/api\/me$/, 500);
  await app.goto('/feed', { timeout: 15_000 });
  await expect(app.getByText(NOT_LOADED)).toBeVisible();

  server.forgetFaults();
  await app.getByRole('button', { name: 'Try again' }).click();

  await expect(app.getByText('bapple')).toBeVisible();
});

test('an answer of a proxy does not remove a kept word', async ({
  app,
  server,
}) => {
  await createWord(app, 'bapple', { story: 'at breakfast' });
  await openWithWorker(app, '/feed');
  await expectKept(app, ['bapple']);
  server.failWith(/^\/api\/entries\//, 403);

  const refusal = answerWithStatus(app, 403);
  await cards(app).first().click();
  await refusal;

  await expect(app.getByText('at breakfast')).toBeVisible();
  expect(await wordsOnDevice(app)).toEqual(['bapple']);
});

test('a page that opens during a waiting sign-out keeps no account', async ({
  app,
  server,
}) => {
  await expectKept(app, []);
  await signOutWithoutNetwork(app, server);
  await expect.poll(async () => (await readDevice(app)).email).toBeNull();
  server.comeBack();

  await app.goto('/feed');
  await expect(app).toHaveURL(/\/login$/);
  await app.waitForTimeout(500);

  expect((await readDevice(app)).email).toBeNull();
});

test('an old answer in the cache of the previous version cannot come back', async ({
  app,
}) => {
  await expectKept(app, []);
  const addresses: string[] = [];
  app.on('request', (request) => {
    if (request.url().includes('/api/entries?')) addresses.push(request.url());
  });
  await announce(app, 'online');
  await expect.poll(() => addresses.length).toBe(1);
  await app.waitForTimeout(300);
  await announce(app, 'online');
  await expect.poll(() => addresses.length).toBe(2);
  expect(addresses[0]).not.toBe(addresses[1]);

  await app.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.unregister();
    const cache = await caches.open('vocabu-api');
    await cache.put('/api/entries', new Response('old'));
  });
  await openWithWorker(app, '/feed');

  await expect
    .poll(() => app.evaluate(() => caches.has('vocabu-api')))
    .toBe(false);
});
