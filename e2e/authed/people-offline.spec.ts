import { clickUntil, expect, openCompose, openInApp } from './fixtures';
import { TONE, momentOf, waitUntilReady } from './moments';
import {
  MIRA,
  addPerson,
  addWord,
  changePerson,
  forgetPeopleOnDevice,
  listPeople,
  onAnotherDevice,
  openPersonSheet,
  personRow,
  readPeopleOnDevice,
  removeOnScreen,
  removePerson,
  renameOnScreen,
} from './people';
import {
  AFTER_THE_LIMIT,
  announce,
  launchOffline,
  openNewLink,
  openWithWorker,
  signOut,
  test,
} from './unreliable-app';
import { HAS_BUCKET } from './unreliable-server';
import {
  CREATION,
  card,
  endSessionOnServer,
  expectOnServer,
  listOnServer,
  write,
} from './waiting';
import type { Page } from '@playwright/test';

const PERSON = /^\/api\/speakers\/[^/]+$/;
const NEW_PERSON = /^\/api\/speakers$/;
const PEOPLE = /^\/api\/speakers(\?|$)/;
const LATER_PAGES = /^\/api\/entries\?.*cursor=/;
const WORDS_REQUEST = /^GET \/api\/entries\?/;
const WORDS = /^\/api\/entries\?/;
const NOT_CONFIRMED = "Couldn't confirm the change.";
const CHANGE_LIMIT = { timeout: 20_000 };

const expectOnDevice = (
  page: Page,
  people: string[],
  speakers: Record<string, string | null>,
) =>
  expect
    .poll(() => readPeopleOnDevice(page), AFTER_THE_LIMIT)
    .toEqual({ people, speakers });

const choose = (page: Page, name: string) =>
  clickUntil(page.locator('.chips__chip', { hasText: name }), () =>
    expect(page.locator('.chips__chip--active')).toHaveText(name, {
      timeout: 1000,
    }),
  );

const seedMira = async (page: Page) => {
  const mira = await addPerson(page.request);
  const word = await addWord(page.request, { word: 'bapple', sid: mira.id });
  await openWithWorker(page, '/feed');
  await expectOnDevice(page, ['Mira'], { bapple: 'Mira' });
  return { mira, word };
};

test('the list opens without a network on a device that never showed it', async ({
  app,
  server,
}) => {
  await seedMira(app);
  await addPerson(app.request, { name: 'Nico' });
  await openWithWorker(app, '/feed');
  await expectOnDevice(app, ['Mira', 'Nico'], { bapple: 'Mira' });

  await launchOffline(app, server);
  await app.goto('/profile');
  await app.getByRole('link', { name: 'My people' }).click();

  await expect(personRow(app, 'Mira')).toContainText('my daughter');
  await expect(personRow(app, 'Mira')).toContainText('1 word');
  await expect(personRow(app, 'Nico')).toContainText('0 words');
});

test('without a kept list the screen loads, fails and tries again', async ({
  app,
  server,
}) => {
  await openWithWorker(app, '/feed');
  await expectOnDevice(app, [], {});
  await forgetPeopleOnDevice(app);
  const release = server.hold(PEOPLE, 'GET');
  await openInApp(app, '/people');
  await expect(app.getByText('Loading the people…')).toBeVisible();
  await expect(app.getByText('Nobody here yet')).toHaveCount(0);

  server.goDown();
  release();
  await expect(app.getByText("The people couldn't load just now.")).toBeVisible(
    AFTER_THE_LIMIT,
  );
  await expect(app.getByText('Nobody here yet')).toHaveCount(0);

  server.comeBack();
  server.forgetFaults();
  await app.getByRole('button', { name: /try again/i }).click();
  await expect(app.getByText('Nobody here yet')).toBeVisible();
});

test('a new name is everywhere after a launch without a network', async ({
  app,
  server,
}) => {
  const { word } = await seedMira(app);
  await openInApp(app, '/people');
  await expect(await renameOnScreen(app, /Mira/, 'Mirabelle')).toBeHidden();
  await expectOnDevice(app, ['Mirabelle'], { bapple: 'Mirabelle' });

  await launchOffline(app, server);

  await expect(card(app, 'bapple')).toContainText('Mirabelle · my daughter');
  await openCompose(app);
  await expect(app.getByRole('button', { name: 'Mirabelle' })).toBeVisible();
  await app.goto(`/entries/${word.id}`);
  await expect(app.locator('.detail__meta')).toContainText('Mirabelle');
});

test('a removal is everywhere after a launch without a network', async ({
  app,
  server,
}) => {
  await seedMira(app);
  await openInApp(app, '/people');
  await expect(await removeOnScreen(app, /Mira/)).toBeHidden();
  await expectOnDevice(app, [], { bapple: 'Mira' });

  await launchOffline(app, server);

  await expect(card(app, 'bapple')).toContainText('Mira');
  await expect(card(app, 'bapple')).not.toContainText('my daughter');
  await openCompose(app);
  await expect(app.locator('.chips__chip')).toHaveText(['someone new']);
});

test('a creation on its way does not leave the old name', async ({
  app,
  server,
}) => {
  await seedMira(app);
  const releaseCreation = server.holdAnswer(CREATION, 'POST');
  await write(app, 'late');
  await choose(app, 'Mira');
  await app.getByRole('button', { name: /^keep$/i }).click();
  await expectOnServer(app, ['late', 'bapple']);
  await openInApp(app, '/people');
  await expect(await renameOnScreen(app, /Mira/, 'Mirabelle')).toBeHidden();

  releaseCreation();

  await expectOnDevice(app, ['Mirabelle'], {
    bapple: 'Mirabelle',
    late: 'Mirabelle',
  });
});

test('a read on its way does not bring the old name back', async ({
  app,
  server,
}) => {
  await seedMira(app);
  await openInApp(app, '/people');
  const askedBefore = server.countRequests(WORDS_REQUEST);
  const release = server.holdAnswer(WORDS, 'GET');
  await announce(app, 'online');
  await expect
    .poll(() => server.countRequests(WORDS_REQUEST))
    .toBeGreaterThan(askedBefore);
  await expect(await renameOnScreen(app, /Mira/, 'Mirabelle')).toBeHidden();

  release();

  await expect
    .poll(() => server.countRequests(WORDS_REQUEST))
    .toBeGreaterThan(askedBefore + 1);
  await expectOnDevice(app, ['Mirabelle'], { bapple: 'Mirabelle' });
});

test('a new name from another device reaches a word after the first page', async ({
  app,
  server,
}) => {
  const mira = await addPerson(app.request);
  await addWord(app.request, { word: 'oldest', sid: mira.id });
  await Promise.all(
    Array.from({ length: 51 }, (_, index) =>
      addWord(app.request, { word: `word ${index}` }),
    ),
  );
  await openWithWorker(app, '/feed');
  const nameOfOldest = async () =>
    (await readPeopleOnDevice(app)).speakers.oldest;
  await expect.poll(nameOfOldest, AFTER_THE_LIMIT).toBe('Mira');

  const elsewhere = await onAnotherDevice(app);
  await changePerson(elsewhere, mira.id, { name: 'Mirabelle' });
  server.failWith(LATER_PAGES, 500);
  await openInApp(app, '/people');
  await expect(personRow(app, 'Mirabelle')).toBeVisible();
  expect(await nameOfOldest()).toBe('Mira');

  server.forgetFaults();
  await openInApp(app, '/feed');
  await openInApp(app, '/people');
  await expect.poll(nameOfOldest, AFTER_THE_LIMIT).toBe('Mirabelle');

  await changePerson(elsewhere, mira.id, { name: 'Mira again' });
  await openWithWorker(app, '/feed');
  await expect.poll(nameOfOldest, AFTER_THE_LIMIT).toBe('Mira again');
});

test('a name that the server rendered stays when the words fail', async ({
  app,
  server,
}) => {
  const { mira } = await seedMira(app);
  await changePerson(await onAnotherDevice(app), mira.id, {
    name: 'Mirabelle',
  });
  server.failWith(WORDS, 500);
  await openWithWorker(app, '/feed');
  await openCompose(app);
  await expect(app.getByRole('button', { name: 'Mirabelle' })).toBeVisible();

  await expect(card(app, 'bapple')).toContainText('Mirabelle');
});

test('nothing of the list stays after a sign-out', async ({ app, server }) => {
  await seedMira(app);
  await signOut(app);
  expect((await readPeopleOnDevice(app)).people).toBeNull();

  await openNewLink(app, 'second-person@example.com');
  server.goDown();
  await app.goto('/people');

  await expect(app.getByText("The people couldn't load just now.")).toBeVisible(
    AFTER_THE_LIMIT,
  );
  await expect(app.getByText('Mira')).toHaveCount(0);
});

test('a change without a network keeps the text and the old name', async ({
  app,
  server,
}) => {
  await seedMira(app);
  await openInApp(app, '/people');
  await expect(personRow(app, 'Mira')).toBeVisible();
  server.goDown();

  const sheet = await renameOnScreen(app, /Mira/, 'Mirabelle');

  await expect(sheet.getByRole('alert')).toContainText(NOT_CONFIRMED);
  await expect(sheet.getByLabel('Name', { exact: true })).toHaveValue(
    'Mirabelle',
  );
  await expect(app.locator('.people__name')).toHaveText(['Mira']);
  server.failWith(PERSON, 500);
  server.comeBack();
  const trySave = sheet.getByRole('button', { name: 'Save' });
  await trySave.click();
  await expect(sheet.getByRole('alert')).toContainText(NOT_CONFIRMED);
  server.forgetFaults();
  await trySave.click();
  await expect(sheet).toBeHidden();
  await expect(app.locator('.people__name')).toHaveText(['Mirabelle']);
});

test('a server that does not answer is named after 15 seconds', async ({
  app,
  server,
}) => {
  await seedMira(app);
  await openInApp(app, '/people');
  await expect(personRow(app, 'Mira')).toBeVisible();
  server.hold(PERSON, 'PATCH');

  const sheet = await renameOnScreen(app, /Mira/, 'Mirabelle');
  await expect(sheet.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  await app.keyboard.press('Escape');
  await expect(sheet).toBeVisible();

  await expect(sheet.getByRole('alert')).toContainText(
    NOT_CONFIRMED,
    CHANGE_LIMIT,
  );
});

test('a lost answer to a new name still reaches the list and the words', async ({
  app,
  server,
}) => {
  await seedMira(app);
  await openInApp(app, '/people');
  server.loseAnswer(PERSON);

  const sheet = await renameOnScreen(app, /Mira/, 'Mirabelle');

  await expect(sheet.getByRole('alert')).toContainText(NOT_CONFIRMED);
  await expectOnDevice(app, ['Mirabelle'], { bapple: 'Mirabelle' });
  await expect(app.locator('.people__name')).toHaveText(['Mirabelle']);
});

test('a lost answer to a removal is repaired by the second tap', async ({
  app,
  server,
}) => {
  await seedMira(app);
  await openInApp(app, '/people');
  await expect(personRow(app, 'Mira')).toBeVisible();
  server.loseAnswer(PERSON);
  const sheet = await removeOnScreen(app, /Mira/);
  await expect(sheet.getByRole('alert')).toContainText(NOT_CONFIRMED);

  server.forgetFaults();
  await sheet.getByRole('button', { name: 'Yes, remove' }).click();

  await expect(sheet).toBeHidden();
  await expect(app.getByText('Nobody here yet')).toBeVisible();
  await expectOnDevice(app, [], { bapple: 'Mira' });
});

test('a lost answer to an addition shows the person before a second try', async ({
  app,
  server,
}) => {
  await openInApp(app, '/people');
  await expect(app.getByText('Nobody here yet')).toBeVisible();
  server.loseAnswer(NEW_PERSON);
  const sheet = await openPersonSheet(app, 'Add someone');
  await sheet.getByLabel('Name', { exact: true }).fill('Nico');
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(sheet.getByRole('alert')).toContainText('they were added');
  await expect(personRow(app, 'Nico')).toHaveCount(1);
  server.forgetFaults();
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(sheet).toBeHidden();
  await expect(personRow(app, 'Nico')).toHaveCount(1);

  server.loseAnswer(NEW_PERSON);

  await openInApp(app, '/feed');
  const form = await openCompose(app);
  await app.getByRole('button', { name: 'someone new' }).click();
  await form.getByLabel('Name', { exact: true }).fill('Theo');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('they were added');
  await expect(app.locator('.chips__chip', { hasText: 'Theo' })).toBeVisible();
  server.forgetFaults();
  expect((await listPeople(app.request)).map(({ name }) => name)).toEqual([
    'Theo',
    'Nico',
  ]);
});

test('a session that ended leads to sign-in', async ({ app }) => {
  await seedMira(app);
  await openInApp(app, '/people');
  await expect(personRow(app, 'Mira')).toBeVisible();
  await endSessionOnServer(app);

  await renameOnScreen(app, /Mira/, 'Mirabelle');

  await expect(app).toHaveURL(/\/login$/, AFTER_THE_LIMIT);
});

test('somebody who was added in the form is offered without a network', async ({
  app,
  server,
}) => {
  await seedMira(app);
  const form = await openCompose(app);
  await app.getByRole('button', { name: 'someone new' }).click();
  await form.getByLabel('Name', { exact: true }).fill('Nico');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(app.locator('.chips__chip--active')).toHaveText('Nico');

  await launchOffline(app, server);
  await openCompose(app);

  await expect(app.locator('.chips__chip')).toHaveText([
    'Mira',
    'Nico',
    'someone new',
  ]);
});

test('a word and its recording arrive once after the person was removed', async ({
  app,
  server,
}) => {
  test.skip(!HAS_BUCKET, 'needs the local bucket');
  const { mira } = await seedMira(app);
  server.goDown();
  const form = await write(app, 'waits');
  await choose(app, 'Mira');
  await form.locator('input[type=file]').setInputFiles(TONE);
  await form.getByRole('button', { name: /^keep$/i }).click();
  await expect(form).toBeHidden();
  await removePerson(await onAnotherDevice(app), mira.id);

  server.comeBack();
  await announce(app, 'online');

  await expectOnServer(app, ['waits', 'bapple']);
  const [sent] = await listOnServer(app);
  await expect
    .poll(() => momentOf(app, sent?.id ?? ''), AFTER_THE_LIMIT)
    .not.toBeNull();
  await waitUntilReady(app, (await momentOf(app, sent?.id ?? '')) as string);
  expect(await listOnServer(app)).toMatchObject([
    { word: 'waits', sid: null, speaker: { name: MIRA.name, rel: null } },
    { word: 'bapple', sid: null },
  ]);
  await expect(card(app, 'waits')).toContainText('Mira');
});

test('a first name that comes back after a lost answer is sent again', async ({
  app,
  server,
}) => {
  await seedMira(app);
  await openInApp(app, '/people');
  server.loseAnswer(PERSON);
  const sheet = await renameOnScreen(app, /Mira/, 'Mirabelle');
  await expect(sheet.getByRole('alert')).toContainText(NOT_CONFIRMED);
  server.forgetFaults();
  await sheet.getByLabel('Name', { exact: true }).fill('Mira');
  await sheet.getByRole('button', { name: 'Save' }).click();

  await expect(sheet).toBeHidden();
  expect((await listPeople(app.request)).map(({ name }) => name)).toEqual([
    'Mira',
  ]);
});

test('an addition after a failed list shows all the people', async ({
  app,
  server,
}) => {
  await seedMira(app);
  await forgetPeopleOnDevice(app);
  server.failWith(PEOPLE, 500);
  await openInApp(app, '/people');
  await expect(app.getByText("The people couldn't load just now.")).toBeVisible(
    AFTER_THE_LIMIT,
  );
  server.forgetFaults();
  const sheet = await openPersonSheet(app, 'Add someone');
  await sheet.getByLabel('Name', { exact: true }).fill('Nico');
  await sheet.getByRole('button', { name: 'Add' }).click();

  await expect(personRow(app, 'Nico')).toBeVisible();
  await expect(personRow(app, 'Mira')).toBeVisible();
});

test('a device without a list offers the speakers of its words', async ({
  app,
  server,
}) => {
  await seedMira(app);
  server.goDown();
  await forgetPeopleOnDevice(app);
  await openCompose(app);

  await expect(app.locator('.chips__chip')).toHaveText(['Mira', 'someone new']);
});

test('a late answer to an addition does not choose the person for the next word', async ({
  app,
  server,
}) => {
  await seedMira(app);
  const release = server.holdAnswer(NEW_PERSON, 'POST');
  const form = await openCompose(app);
  await app.getByRole('button', { name: 'someone new' }).click();
  await form.getByLabel('Name', { exact: true }).fill('Nico');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await form
    .getByRole('button', { name: /^cancel$/i })
    .first()
    .click();
  await expect(form).toBeHidden();
  await openCompose(app);
  release();

  await expect(app.locator('.chips__chip', { hasText: 'Nico' })).toBeVisible();
  await expect(app.locator('.chips__chip--active')).toHaveCount(0);
});

test('a chosen person who was removed elsewhere stays with the word', async ({
  app,
}) => {
  const { mira, word } = await seedMira(app);
  await openInApp(app, `/entries/${word.id}`);
  await removePerson(await onAnotherDevice(app), mira.id);
  await clickUntil(app.getByRole('button', { name: /more actions/i }), () =>
    expect(app.locator('.actions__menu')).toBeVisible({ timeout: 1000 }),
  );
  await app.getByRole('menuitem', { name: /edit word/i }).click();
  await expect
    .poll(async () => (await readPeopleOnDevice(app)).people)
    .toEqual([]);
  const chosen = app.locator('.chips__chip--active');
  await expect(chosen).toHaveText('Mira');
  await chosen.click();
  await expect(chosen).toHaveText('Mira');
});
