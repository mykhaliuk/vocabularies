import { clickUntil, expect, settleHydration, test } from './fixtures';
import {
  MIRA,
  addPerson,
  addWord,
  changePerson,
  listPeople,
  openPersonSheet,
  personRow,
  readWord,
  removePerson,
} from './people';
import type { Page } from '@playwright/test';

const namesInOrder = (page: Page) =>
  page.locator('.people__name').allInnerTexts();

test.beforeEach(async ({ authedPage }) => {
  await authedPage.clock.setFixedTime(new Date('2026-12-26T10:00:00Z'));
});

test('each row says who the person is and how many words they have', async ({
  authedPage: page,
}) => {
  const mira = await addPerson(page.request);
  await addPerson(page.request, { name: 'Nico' });
  await addPerson(page.request, { name: 'Theo', birthday: '2025-02-14' });
  await addWord(page.request, { word: 'one', sid: mira.id });
  await page.goto('/people');

  await expect(personRow(page, 'Mira')).toContainText('my daughter · 2 y');
  await expect(personRow(page, 'Mira')).toContainText('1 word');
  await expect(personRow(page, 'Nico')).toContainText('no relation yet');
  await expect(personRow(page, 'Nico')).toContainText('0 words');
  await expect(personRow(page, 'Theo')).toContainText('22 mo');
  await expect(personRow(page, 'Theo')).not.toContainText('no relation yet');
});

test('nobody yet, and then somebody who is used in the form', async ({
  authedPage: page,
}) => {
  await page.goto('/people');
  await expect(page.getByText('Nobody here yet')).toBeVisible();

  const sheet = await openPersonSheet(page, 'Add someone');
  await expect(sheet.getByLabel('Name', { exact: true })).toBeFocused();
  await expect(sheet.getByRole('button', { name: 'Add' })).toBeDisabled();
  await sheet.getByLabel('Name', { exact: true }).fill('Nico');
  await sheet.getByRole('button', { name: 'my son' }).click();
  await sheet.getByRole('button', { name: 'Add' }).click();

  await expect(sheet).toBeHidden();
  await expect(personRow(page, 'Nico')).toContainText('my son');
  await expect(personRow(page, 'Nico')).toContainText('0 words');
  await page.goto('/feed');
  await settleHydration(page);
  await page.locator('.bottom-nav__fab').click();
  await expect(page.getByRole('button', { name: 'Nico' })).toBeVisible();
});

test('a correction reaches the list, the feed and the age on each day', async ({
  authedPage: page,
}) => {
  const mira = await addPerson(page.request, { name: 'Mira' });
  for (const saidAt of ['2025-10-01', '2026-05-10', '2026-12-20']) {
    await addWord(page.request, { word: saidAt, sid: mira.id, saidAt });
  }
  await page.goto('/people');
  const sheet = await openPersonSheet(page, /Mira/);
  await sheet.getByLabel('Name', { exact: true }).fill('Mirabelle');
  await sheet.getByLabel('Birthday').fill('2024-09-10');
  await sheet.getByRole('button', { name: 'Save' }).click();

  await expect(sheet).toBeHidden();
  await expect(personRow(page, 'Mirabelle')).toContainText('2 y');
  await page.getByRole('button', { name: 'Back' }).click();
  await page.goto('/feed');
  await expect(page.locator('.entry__speaker')).toHaveText([
    'Mirabelle · 2 y',
    'Mirabelle · 20 mo',
    'Mirabelle · 12 mo',
  ]);
});

test('a cleared relation and birthday stay cleared', async ({
  authedPage: page,
}) => {
  const mira = await addPerson(page.request);
  const { id } = await addWord(page.request, { word: 'bapple', sid: mira.id });
  await page.goto('/people');
  const sheet = await openPersonSheet(page, /Mira/);
  await expect(sheet.getByLabel('Birthday')).toHaveValue(MIRA.birthday);
  await sheet.getByLabel('Relation').fill('');
  await sheet.getByLabel('Birthday').fill('');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();

  await expect(personRow(page, 'Mira')).toContainText('no relation yet');
  await page.reload();
  await expect(personRow(page, 'Mira')).toContainText('no relation yet');
  expect((await readWord(page.request, id)).speaker).toMatchObject({
    name: 'Mira',
    rel: null,
    birthday: null,
  });
});

test('a removal takes two taps, and the first one is forgotten', async ({
  authedPage: page,
}) => {
  const mira = await addPerson(page.request);
  const { id } = await addWord(page.request, { word: 'bapple', sid: mira.id });
  await page.goto('/people');
  const sheet = await openPersonSheet(page, /Mira/);
  const ask = sheet.getByRole('button', { name: 'Remove from my people' });
  await ask.click();
  await expect(sheet.getByText('This cannot be undone')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(personRow(page, 'Mira').getByRole('button')).toBeFocused();

  await openPersonSheet(page, /Mira/);
  await ask.click();
  await sheet.getByRole('button', { name: 'Yes, remove' }).click();

  await expect(sheet).toBeHidden();
  await expect(page.getByText('Nobody here yet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add someone' })).toBeFocused();
  expect(await listPeople(page.request)).toEqual([]);
  await page.goto(`/entries/${id}`);
  await expect(page.locator('.detail__meta')).toHaveText('Mira');
});

test('the order stays while the screen is open', async ({
  authedPage: page,
}) => {
  const dad = await addPerson(page.request, { name: 'Dad' });
  await addPerson(page.request);
  await page.goto('/people', { waitUntil: 'networkidle' });
  expect(await namesInOrder(page)).toEqual(['Mira', 'Dad']);
  await addWord(page.request, { word: 'newest', sid: dad.id });
  await page.route('**/api/speakers/*', (route) => route.abort());

  const sheet = await openPersonSheet(page, /Mira/);
  await sheet.getByLabel('Relation').fill('my girl');
  await sheet.getByRole('button', { name: 'Save' }).click();

  await expect(personRow(page, 'Dad')).toContainText('1 word');
  expect(await namesInOrder(page)).toEqual(['Mira', 'Dad']);
});

test('a person who is gone is named, and the list follows', async ({
  authedPage: page,
}) => {
  await addPerson(page.request, { name: 'Dad' });
  const mira = await addPerson(page.request);
  await page.goto('/people');
  const sheet = await openPersonSheet(page, /Mira/);
  await removePerson(page.request, mira.id);
  await sheet.getByLabel('Relation').fill('my girl');
  await sheet.getByRole('button', { name: 'Save' }).click();

  await expect(sheet.getByRole('alert')).toHaveText(
    'This person is no longer in the list.',
  );
  await expect(page.locator('.people__name')).toHaveText(['Dad']);
});

test('a new name keeps a birthday that another device added meanwhile', async ({
  authedPage: page,
}) => {
  const mira = await addPerson(page.request, { name: 'Mira' });
  await page.goto('/people');
  const sheet = await openPersonSheet(page, /Mira/);
  await changePerson(page.request, mira.id, { birthday: MIRA.birthday });
  await sheet.getByLabel('Name', { exact: true }).fill('Mirabelle');
  await sheet.getByRole('button', { name: 'Save' }).click();

  await expect(personRow(page, 'Mirabelle')).toContainText('2 y');
  expect(await listPeople(page.request)).toMatchObject([
    { name: 'Mirabelle', birthday: MIRA.birthday },
  ]);
});

test('a sheet without a change closes and sends nothing', async ({
  authedPage: page,
}) => {
  await addPerson(page.request);
  await page.goto('/people');
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH') sent.push(request.url());
  });
  const sheet = await openPersonSheet(page, /Mira/);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  expect(sent).toEqual([]);
});

test('the way back leads to the profile tab', async ({ authedPage: page }) => {
  const back = page.getByRole('button', { name: 'Back' });
  await page.goto('/profile');
  await settleHydration(page);
  await page.getByRole('link', { name: 'My people' }).click();
  await expect(page).toHaveURL(/\/people$/);
  await back.click();
  await expect(page).toHaveURL(/\/profile$/);

  await page.goto('about:blank');
  await page.goto('/people');
  await clickUntil(back, () =>
    expect(page).toHaveURL(/\/profile$/, { timeout: 1000 }),
  );
});

test('a small screen shows what a removal means before the second tap', async ({
  authedPage: page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await addPerson(page.request, {
    ...MIRA,
    name: 'Great-grandmother Alexandra-Victoria',
  });
  await page.goto('/people');
  await expect(page.getByText('my daughter · 2 y')).toBeInViewport();
  const sheet = await openPersonSheet(page, /Great-grandmother/);
  await sheet.getByRole('button', { name: 'Remove from my people' }).click();

  await expect(sheet.getByText('This cannot be undone')).toBeInViewport({
    ratio: 1,
  });
});
