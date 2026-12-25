import { beforeEach, describe, expect, test } from 'bun:test';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { ForeignAnswerError, createOutboxSender } from '~/utils/outbox-sender';
import { createOutboxStore } from '~/utils/outbox-store';
import type { OutboxStore, UnsentWord } from '~/utils/outbox-store';

const OWNER = 'ann@example.com';
const MINUTE_MS = 60_000;

const createItem = (id: string, minute: number): UnsentWord => ({
  id,
  word: id,
  gloss: null,
  story: null,
  sid: null,
  speaker: null,
  saidAt: '2026-01-02',
  state: 'waiting',
  owner: OWNER,
  keptAt: `2026-01-02T10:0${minute}:00.000Z`,
  lastCreationAt: null,
  recording: null,
});

const failure = (status?: number, code?: string) =>
  Object.assign(new Error('failed'), {
    status,
    data: code === undefined ? undefined : { data: { code } },
  });

let outbox: OutboxStore;
let sent: string[];
let clock: number;
const failures = new Map<string, unknown>();
let onCreate: (id: string) => Promise<void>;

const createSender = () =>
  createOutboxSender({
    outbox,
    createWord: async ({ id }) => {
      sent.push(`create ${id}`);
      await onCreate(id);
      if (failures.has(id)) throw failures.get(id);
    },
    deleteWord: async (id) => {
      sent.push(`delete ${id}`);
      if (failures.has(`delete ${id}`)) throw failures.get(`delete ${id}`);
    },
    onDeleted: async (id) => {
      sent.push(`gone ${id}`);
    },
    now: () => clock,
  });

const states = async () =>
  Object.fromEntries(
    (await outbox.list(OWNER)).map(({ id, state }) => [id, state]),
  );

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  outbox = createOutboxStore();
  sent = [];
  clock = 10 * MINUTE_MS;
  failures.clear();
  onCreate = async () => {};
  await outbox.add(createItem('young', 2));
  await outbox.add(createItem('old', 1));
});

describe('a creation', () => {
  test('sends the oldest word first and forgets what was accepted', async () => {
    await createSender().runRound(OWNER);

    expect(sent).toEqual(['create old', 'create young']);
    expect(await states()).toEqual({});
  });

  test.each([
    ['no answer', failure()],
    ['408', failure(408)],
    ['429', failure(429)],
    ['401', failure(401)],
    ['another account', failure(409, 'OWNER_MISMATCH')],
  ] as const)('%s ends the round and loses nothing', async (_, error) => {
    failures.set('old', error);

    await createSender().runRound(OWNER);

    expect(sent).toEqual(['create old']);
    expect(await states()).toEqual({ old: 'waiting', young: 'waiting' });
  });

  test.each([
    ['a 5xx', failure(500), 'waiting'],
    ['a page of a proxy', new ForeignAnswerError(), 'waiting'],
    ['a 403 of a firewall', failure(403), 'waiting'],
    ['a 400', failure(400), 'refused'],
    ['a code of the app', failure(404, 'SPEAKER_NOT_FOUND'), 'refused'],
  ] as const)(
    '%s holds one word and not the next one',
    async (_, error, state) => {
      failures.set('old', error);

      await createSender().runRound(OWNER);

      expect(sent).toEqual(['create old', 'create young']);
      expect(await states()).toEqual({ old: state });
    },
  );

  test('a refused word is not sent again by itself', async () => {
    await outbox.refuse('old');

    await createSender().runRound(OWNER);

    expect(sent).toEqual(['create young']);
  });

  test('a word that is deleted on its way is deleted on the server', async () => {
    onCreate = async (id) => {
      if (id === 'old') await outbox.discard(id);
    };

    await createSender().runRound(OWNER);

    expect(sent).toEqual([
      'create old',
      'delete old',
      'gone old',
      'create young',
    ]);
    expect(await states()).toEqual({});
  });
});

describe('a deletion', () => {
  const NOT_FOUND = failure(404, 'ENTRY_NOT_FOUND');

  beforeEach(async () => {
    await outbox.removeUnsent(OWNER);
    await outbox.add(createItem('old', 1));
    await outbox.startCreation('old', clock);
    await outbox.discard('old');
  });

  test('ends when the server deleted the word', async () => {
    await createSender().runRound(OWNER);

    expect(sent).toEqual(['delete old', 'gone old']);
    expect(await states()).toEqual({});
  });

  test('waits while a late creation can still arrive', async () => {
    failures.set('delete old', NOT_FOUND);
    clock += MINUTE_MS - 1;

    await createSender().runRound(OWNER);
    expect(await states()).toEqual({ old: 'discarded' });

    clock += 1;
    await createSender().runRound(OWNER);
    expect(await states()).toEqual({});
  });

  test('ends on a 404 when the clock was set back', async () => {
    failures.set('delete old', NOT_FOUND);
    clock -= MINUTE_MS;

    await createSender().runRound(OWNER);

    expect(await states()).toEqual({});
  });

  test.each([
    ['a 404 of a proxy', failure(404)],
    ['a 5xx', failure(503)],
  ] as const)('%s does not end it', async (_, error) => {
    failures.set('delete old', error);
    clock += 2 * MINUTE_MS;

    await createSender().runRound(OWNER);

    expect(await states()).toEqual({ old: 'discarded' });
  });
});
