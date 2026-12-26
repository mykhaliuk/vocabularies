import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, signIn, test } from './fixtures';
import {
  MIRA,
  addPerson,
  addWord,
  changePerson,
  listPeople,
  readWord,
  removePerson,
  withDatabase,
} from './people';

const NOT_FOUND = 404;
const LONG_ENOUGH_TO_FINISH_MS = 700;

const isSettled = async (work: Promise<unknown>) =>
  Promise.race([
    work.then(() => true),
    sleep(LONG_ENOUGH_TO_FINISH_MS).then(() => false),
  ]);

test('the list counts the words of each person, last used first', async ({
  authedPage,
}) => {
  const { request } = authedPage;
  const mira = await addPerson(request);
  const dad = await addPerson(request, { name: 'Dad' });
  const first = await addPerson(request, { name: 'Grandma' });
  const second = await addPerson(request, { name: 'Grandma' });
  await addWord(request, { word: 'one', sid: dad.id });
  await addWord(request, { word: 'two', sid: mira.id });
  await addWord(request, { word: 'three', sid: mira.id });
  await addWord(request, { word: 'mine' });

  const people = await listPeople(request);

  expect(people.map(({ id, wordCount }) => [id, wordCount])).toEqual([
    [mira.id, 2],
    [dad.id, 1],
    [second.id, 0],
    [first.id, 0],
  ]);
});

test('a correction changes the given fields in the list and in the words', async ({
  authedPage,
}) => {
  const { request } = authedPage;
  const mira = await addPerson(request);
  const { id } = await addWord(request, { word: 'bapple', sid: mira.id });

  const renamed = await changePerson(request, mira.id, { name: ' Mirabelle ' });

  expect(renamed.status()).toBe(200);
  expect(await renamed.json()).toEqual({
    speaker: { id: mira.id, ...MIRA, name: 'Mirabelle', tone: mira.tone },
  });
  await changePerson(request, mira.id, { rel: null, birthday: null });
  expect((await readWord(request, id)).speaker).toEqual({
    name: 'Mirabelle',
    tone: mira.tone,
    rel: null,
    birthday: null,
  });
});

test('a removal leaves the latest name on the words of that person only', async ({
  authedPage,
}) => {
  const { request } = authedPage;
  const mira = await addPerson(request);
  const dad = await addPerson(request, { name: 'Dad', rel: 'my dad' });
  const hers = await addWord(request, { word: 'bapple', sid: mira.id });
  const his = await addWord(request, { word: 'kaput', sid: dad.id });
  await changePerson(request, mira.id, { name: 'Mirabelle' });

  expect((await removePerson(request, mira.id)).status()).toBe(204);

  expect(await readWord(request, hers.id)).toMatchObject({
    sid: null,
    speaker: { name: 'Mirabelle', tone: mira.tone, rel: null, birthday: null },
    updatedAt: hers.updatedAt,
  });
  expect(await readWord(request, his.id)).toEqual(his);
  expect((await listPeople(request)).map(({ name }) => name)).toEqual(['Dad']);
  expect((await removePerson(request, mira.id)).status()).toBe(NOT_FOUND);
});

test('a person of another account cannot be changed, removed or used', async ({
  authedPage,
  browser,
}) => {
  const mira = await addPerson(authedPage.request);
  const context = await browser.newContext();
  const stranger = await context.newPage();
  await signIn(stranger);
  const { request } = stranger;

  const refused = [
    await changePerson(request, mira.id, { name: 'Mine' }),
    await changePerson(request, randomUUID(), { name: 'Mine' }),
    await removePerson(request, mira.id),
  ];
  const word = await addWord(request, {
    word: 'stolen',
    sid: mira.id,
    speaker: { name: 'Guess', tone: 'rose' },
  });

  const answers = await Promise.all(refused.map((answer) => answer.json()));
  expect(refused.map((answer) => answer.status())).toEqual([404, 404, 404]);
  for (const { data } of answers) {
    expect(data).toEqual({ code: 'SPEAKER_NOT_FOUND' });
  }
  expect(word).toMatchObject({
    sid: null,
    speaker: { name: 'Guess', rel: null, birthday: null },
  });
  expect(await listPeople(authedPage.request)).toEqual([
    { ...mira, wordCount: 0 },
  ]);
  await context.close();
});

test('a word of a removed person arrives once, with the name', async ({
  authedPage,
}) => {
  const { request } = authedPage;
  const mira = await addPerson(request);
  await removePerson(request, mira.id);
  const id = randomUUID();
  const word = { id, word: 'bapple', sid: mira.id };
  const speaker = { name: 'Mira', tone: mira.tone };

  const nameless = await request.post('/api/entries', { data: word });
  expect(nameless.status()).toBe(NOT_FOUND);
  await addWord(request, { ...word, speaker });
  const repeated = await addWord(request, { ...word, speaker });

  expect(repeated).toMatchObject({
    id,
    sid: null,
    speaker: { ...speaker, rel: null, birthday: null },
  });
  const answer = await request.get('/api/entries');
  const { entries } = (await answer.json()) as { entries: unknown[] };
  expect(entries).toHaveLength(1);
});

test('the person in the list wins over the name in the request', async ({
  authedPage,
}) => {
  const { request } = authedPage;
  const mira = await addPerson(request);

  const word = await addWord(request, {
    word: 'bapple',
    sid: mira.id,
    speaker: { name: 'Wrong', tone: 'ink' },
  });
  await removePerson(request, mira.id);

  expect(word.speaker).toEqual({ ...MIRA, tone: mira.tone });
  expect((await readWord(request, word.id)).speaker?.name).toBe('Mira');
});

test('an empty speaker clears a person of the list and keeps a removed one', async ({
  authedPage,
}) => {
  const { request } = authedPage;
  const mira = await addPerson(request);
  const dad = await addPerson(request, { name: 'Dad' });
  const cleared = await addWord(request, { word: 'mine', sid: dad.id });
  const kept = await addWord(request, { word: 'bapple', sid: mira.id });
  await removePerson(request, mira.id);
  const asTheOldFormDoes = { gloss: 'apple', sid: null };

  for (const { id } of [cleared, kept]) {
    await request.patch(`/api/entries/${id}`, { data: asTheOldFormDoes });
  }

  expect((await readWord(request, cleared.id)).speaker).toBeNull();
  expect((await readWord(request, kept.id)).speaker).toMatchObject({
    name: 'Mira',
    tone: mira.tone,
  });
  await request.patch(`/api/entries/${kept.id}`, { data: { sid: dad.id } });
  expect((await readWord(request, kept.id)).speaker?.name).toBe('Dad');
});

test('a removal waits for a new name that is being written', async ({
  authedPage,
}) => {
  const { request } = authedPage;
  const mira = await addPerson(request);
  const { id } = await addWord(request, { word: 'bapple', sid: mira.id });

  await withDatabase(async (client) => {
    await client.query('begin');
    await client.query('update speakers set name = $1 where id = $2', [
      'Mirabelle',
      mira.id,
    ]);
    const removal = removePerson(request, mira.id);
    expect(await isSettled(removal)).toBe(false);
    await client.query('commit');
    expect((await removal).status()).toBe(204);
  });

  expect((await readWord(request, id)).speaker?.name).toBe('Mirabelle');
});

test('a word that is sent during the removal arrives with its repeat', async ({
  authedPage,
}) => {
  const { request } = authedPage;
  const mira = await addPerson(request);
  const word = {
    id: randomUUID(),
    word: 'bapple',
    sid: mira.id,
    speaker: { name: 'Mira', tone: mira.tone },
  };

  await withDatabase(async (client) => {
    await client.query('begin');
    await client.query('delete from speakers where id = $1', [mira.id]);
    const creation = request.post('/api/entries', { data: word });
    expect(await isSettled(creation)).toBe(false);
    await client.query('commit');
    expect((await creation).status()).toBe(500);
  });

  const arrived = await addWord(request, word);
  expect(arrived).toMatchObject({ sid: null, speaker: { name: 'Mira' } });
});

test('one id gives one person, whatever number of times it is sent', async ({
  authedPage,
  browser,
}) => {
  const { request } = authedPage;
  const id = randomUUID();
  const answers = await Promise.all(
    Array.from({ length: 7 }, () => addPerson(request, { id, name: 'Nico' })),
  );

  expect(new Set(answers.map((person) => person.id))).toEqual(new Set([id]));
  expect(await listPeople(request)).toHaveLength(1);
  const context = await browser.newContext();
  const stranger = await context.newPage();
  await signIn(stranger);
  const taken = await stranger.request.post('/api/speakers', {
    data: { id, name: 'Mine' },
  });
  expect(taken.status()).toBe(NOT_FOUND);
  await context.close();
});
