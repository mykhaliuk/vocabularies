import {
  expect,
  openCompose,
  settleDetailHydration,
  settleHydration,
  test,
} from './fixtures';
import { addPerson, addWord, readWord, removePerson } from './people';
import type { Word } from './people';
import type { Page } from '@playwright/test';

test('a person is added in the form with all three fields', async ({
  authedPage,
}) => {
  await authedPage.clock.setFixedTime(new Date('2026-12-26T10:00:00Z'));
  await authedPage.goto('/feed');
  const sheet = await openCompose(authedPage);

  await sheet.getByRole('button', { name: 'someone new' }).click();
  const add = sheet.getByRole('button', { name: 'Add', exact: true });
  const name = sheet.getByLabel('Name', { exact: true });
  await expect(name).toBeFocused();
  await expect(add).toBeDisabled();

  await name.fill('Mira');
  await sheet.getByRole('button', { name: 'my daughter' }).click();
  await expect(sheet.getByLabel('Relation')).toHaveValue('my daughter');
  await expect(sheet.getByRole('button', { name: 'my son' })).toHaveCount(0);
  await expect(sheet.getByText('add it and each word')).toBeVisible();
  await sheet.getByLabel('Birthday').fill('2025-02-14');
  await expect(sheet.getByText("they're 22 mo today")).toBeVisible();
  await add.click();

  await expect(sheet.locator('.chips__chip--active')).toHaveText('Mira');
  await expect(name).toHaveCount(0);
  const answer = await authedPage.request.get('/api/speakers');
  const { speakers } = (await answer.json()) as { speakers: unknown[] };
  expect(speakers).toEqual([
    expect.objectContaining({
      name: 'Mira',
      rel: 'my daughter',
      birthday: '2025-02-14',
    }),
  ]);
});

const chip = (page: Page, name: string) =>
  page.locator('.chips__chip', { hasText: name });

const activeChip = (page: Page) => page.locator('.chips__chip--active');

const editWord = async (page: Page, id: string) => {
  await page.goto(`/entries/${id}`);
  await settleDetailHydration(page);
  await page.getByRole('button', { name: /more actions/i }).click();
  await page.getByRole('menuitem', { name: /edit word/i }).click();
  await expect(page.locator('.compose--open')).toBeVisible();
};

const save = (page: Page) =>
  page.getByRole('button', { name: /save changes/i }).click();

const expectSaved = (page: Page) =>
  expect(page.locator('.compose--open')).toHaveCount(0);

const speakerOf = async (page: Page, id: string) =>
  (await readWord(page.request, id)).speaker?.name ?? null;

const seed = async (page: Page) => {
  const mira = await addPerson(page.request);
  const dad = await addPerson(page.request, { name: 'Dad' });
  const { id } = await addWord(page.request, { word: 'bapple', sid: mira.id });
  return { mira, dad, id };
};

test('a word of a removed person keeps the name through other changes', async ({
  authedPage: page,
}) => {
  const { mira, id } = await seed(page);
  await removePerson(page.request, mira.id);
  await editWord(page, id);
  await expect(activeChip(page)).toHaveText('Mira');
  await expect(page.locator('.chips__chip')).toHaveText([
    'Dad',
    'Mira',
    'someone new',
  ]);

  await chip(page, 'Mira').click();
  await expect(activeChip(page)).toHaveText('Mira');
  await chip(page, 'Dad').click();
  await expect(activeChip(page)).toHaveText('Dad');
  await chip(page, 'Dad').click();
  await expect(activeChip(page)).toHaveText('Mira');
  await page.locator('#compose-gloss').fill('apple');
  await save(page);
  await expectSaved(page);
  expect(await speakerOf(page, id)).toBe('Mira');

  await editWord(page, id);
  await chip(page, 'Dad').click();
  await save(page);
  await expectSaved(page);
  expect(await speakerOf(page, id)).toBe('Dad');
});

test('a person of the list can be cleared, and the word becomes the own one', async ({
  authedPage: page,
}) => {
  const { id } = await seed(page);
  await editWord(page, id);
  await expect(activeChip(page)).toHaveText('Mira');
  await chip(page, 'Mira').click();
  await expect(activeChip(page)).toHaveCount(0);
  await save(page);
  await expectSaved(page);
  expect(await speakerOf(page, id)).toBeNull();
});

test('a change of the meaning works after a removal on another device', async ({
  authedPage: page,
}) => {
  const { mira, id } = await seed(page);
  await editWord(page, id);
  await expect(activeChip(page)).toHaveText('Mira');
  await removePerson(page.request, mira.id);
  await page.locator('#compose-gloss').fill('apple');
  await save(page);
  await expectSaved(page);
  expect(await speakerOf(page, id)).toBe('Mira');
});

test('a chosen person who is gone is named, and the next save works', async ({
  authedPage: page,
}) => {
  const { dad, id } = await seed(page);
  await editWord(page, id);
  await chip(page, 'Dad').click();
  await expect(activeChip(page)).toHaveText('Dad');
  await removePerson(page.request, dad.id);
  await page.locator('#compose-gloss').fill('apple');
  await save(page);

  await expect(page.getByText('no longer in the list')).toBeVisible();
  await expect(activeChip(page)).toHaveText('Mira');
  await expect(chip(page, 'Dad')).toHaveCount(0);
  await save(page);
  await expectSaved(page);
  expect(await readWord(page.request, id)).toMatchObject({
    gloss: 'apple',
    speaker: { name: 'Mira' },
  });
  await editWord(page, id);
  await expect(activeChip(page)).toHaveText('Mira');
  await expect(chip(page, 'Dad')).toHaveCount(0);
});

test('a save that half succeeded can go back to the first speaker', async ({
  authedPage: page,
}) => {
  const { mira } = await seed(page);
  const { id } = await addWord(page.request, {
    word: 'pasketti',
    sid: mira.id,
    media: { contentType: 'audio/mp4', sizeBytes: 40_000 },
  });
  let isBroken = true;
  await page.route('**/api/entries/*/media', (route) =>
    isBroken && route.request().method() === 'DELETE'
      ? route.fulfill({ status: 500, body: '{}' })
      : route.continue(),
  );
  await editWord(page, id);
  await chip(page, 'Dad').click();
  await page.getByRole('button', { name: /remove/i }).click();
  await save(page);
  await expect(page.getByText("couldn't save your changes")).toBeVisible();
  expect(await speakerOf(page, id)).toBe('Dad');

  isBroken = false;
  await chip(page, 'Mira').click();
  await save(page);
  await expectSaved(page);
  expect(await speakerOf(page, id)).toBe('Mira');
});

test('a new word keeps a person who was removed while it was written', async ({
  authedPage: page,
}) => {
  const { mira } = await seed(page);
  await page.goto('/feed');
  await settleHydration(page);
  const form = await openCompose(page);
  await page.locator('#compose-word').fill('late');
  await chip(page, 'Mira').click();
  await expect(activeChip(page)).toHaveText('Mira');
  await removePerson(page.request, mira.id);
  await form.getByRole('button', { name: /^keep$/i }).click();

  await expect(form).toBeHidden();
  await expect(page.locator('.entry', { hasText: 'late' })).toContainText(
    'Mira',
  );
  await expect
    .poll(async () => {
      const answer = await page.request.get('/api/entries');
      const { entries } = (await answer.json()) as { entries: Word[] };
      return entries.map(({ word, sid, speaker }) => [
        word,
        sid,
        speaker?.name,
      ]);
    })
    .toEqual([
      ['late', null, 'Mira'],
      ['bapple', null, 'Mira'],
    ]);
});
