import { expect, openCompose, test } from './fixtures';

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
