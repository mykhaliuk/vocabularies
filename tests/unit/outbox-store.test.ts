import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test';
import 'fake-indexeddb/auto';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { openDB } from 'idb';
import { createOutboxStore } from '~/utils/outbox-store';
import type {
  OutboxStore,
  Recording,
  SentWord,
  UnsentWord,
} from '~/utils/outbox-store';

const LIMIT_MS = 400;

const createItem = (changes: Partial<UnsentWord> = {}): UnsentWord => ({
  id: 'a',
  word: 'bapple',
  gloss: null,
  story: 'a secret story',
  sid: null,
  speaker: null,
  saidAt: '2026-01-02',
  state: 'waiting',
  owner: 'ann@example.com',
  keptAt: '2026-01-02T10:00:00.000Z',
  lastCreationAt: null,
  recording: null,
  ...changes,
});

const open = () => createOutboxStore({ limitMs: LIMIT_MS });

const holdConnection = async () => {
  const outbox = open();
  await outbox.hasUnsent();
  const realFactory = globalThis.indexedDB;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const slow = createOutboxStore({ limitMs: LIMIT_MS });
  const realOpen = realFactory.open.bind(realFactory);
  const openSpy = spyOn(realFactory, 'open').mockImplementation(
    (name: string, version?: number) => {
      const request = realOpen(name, version);
      const add = request.addEventListener.bind(request);
      request.addEventListener = ((
        type: string,
        listener: (event: Event) => void,
      ) => {
        add(type, (event: Event) => {
          if (type === 'success') void held.then(() => listener(event));
          else listener(event);
        });
      }) as typeof request.addEventListener;
      return request;
    },
  );

  void slow.hasUnsent().catch(() => {});
  openSpy.mockRestore();
  return { slow, release: () => release(), outbox };
};

const readRejection = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => error,
  );

afterEach(() => {
  mock.restore();
});

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe('keeping', () => {
  test('a kept word is there after a restart', async () => {
    await open().add(createItem());

    expect(await open().list('ann@example.com')).toEqual([createItem()]);
  });

  test('a word is listed for its author only', async () => {
    const outbox = open();
    await outbox.add(createItem());
    await outbox.add(createItem({ id: 'b', owner: 'bob@example.com' }));

    const words = await outbox.list('bob@example.com');

    expect(words.map(({ id }) => id)).toEqual(['b']);
  });

  test('a newer write stays when a late one is taken back', async () => {
    const { slow, release, outbox } = await holdConnection();
    expect(await readRejection(slow.add(createItem()))).toMatchObject({
      message: expect.stringContaining('in time'),
    });
    const newer = createItem({ keptAt: '2026-01-02T10:00:09.000Z' });
    const second = slow.add(newer);
    release();
    await second;
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(await outbox.list('ann@example.com')).toEqual([newer]);
  });
});

describe('two tabs that work on one word', () => {
  test('a send does not bring back a word that was removed', async () => {
    const outbox = open();
    await outbox.add(createItem());
    await outbox.removeUnsent('ann@example.com');

    expect(await outbox.startCreation('a', 5)).toBeNull();
    await outbox.refuse('a');

    expect(await outbox.list('ann@example.com')).toEqual([]);
  });

  test('a deleted word is not sent and keeps no text', async () => {
    const outbox = open();
    await outbox.add(createItem());

    expect(await outbox.discard('a')).toBe(true);

    expect(await outbox.startCreation('a', 5)).toBeNull();
    expect(await outbox.list('ann@example.com')).toEqual([
      {
        state: 'discarded',
        id: 'a',
        owner: 'ann@example.com',
        lastCreationAt: null,
      },
    ]);
  });

  test('a refusal does not replace a deletion', async () => {
    const outbox = open();
    await outbox.add(createItem());
    await outbox.discard('a');

    await outbox.refuse('a');
    await outbox.retry('a');

    const [item] = await outbox.list('ann@example.com');
    expect(item?.state).toBe('discarded');
  });
});

describe('the end of a session', () => {
  test('removes the unsent words of one person and keeps the deletions', async () => {
    const outbox = open();
    await outbox.add(createItem());
    await outbox.add(createItem({ id: 'b' }));
    await outbox.refuse('b');
    await outbox.add(createItem({ id: 'c' }));
    await outbox.discard('c');
    await outbox.add(createItem({ id: 'd', owner: 'bob@example.com' }));

    await outbox.removeUnsent('ann@example.com');

    const left = await outbox.list('ann@example.com');
    expect(left.map(({ id }) => id)).toEqual(['c']);
    expect(await outbox.list('bob@example.com')).toHaveLength(1);
  });

  test('a deletion alone does not count as an unsent word', async () => {
    const outbox = open();
    await outbox.add(createItem());
    expect(await outbox.hasUnsent()).toBe(true);

    await outbox.discard('a');

    expect(await outbox.hasUnsent()).toBe(false);
  });
});

const ANN = 'ann@example.com';
const MEGABYTE = 1024 * 1024;

const createRecording = (changes: Partial<Recording> = {}): Recording => ({
  mediaId: 'media-a',
  kind: 'audio',
  type: 'audio/mp4',
  sizeBytes: 5,
  durationSec: 1,
  key: null,
  lastAttachAt: null,
  reason: null,
  ...changes,
});

const createSpoken = (changes: Partial<UnsentWord> = {}) =>
  createItem({ recording: createRecording(), ...changes });

const FILE = new Blob(['voice'], { type: 'audio/mp4' });

const readText = async (outbox: OutboxStore, id = 'a') =>
  (await outbox.readFile(id))?.text() ?? null;

const stateOf = async (outbox: OutboxStore, id = 'a') =>
  (await outbox.list(ANN)).find((item) => item.id === id)?.state ?? null;

const openWith = async (state: SentWord['state'] | 'waiting') => {
  const outbox = open();
  await outbox.add(createSpoken(), FILE);
  if (state === 'waiting') return outbox;
  await outbox.settleCreation('a');
  if (state === 'recording-refused') await outbox.refuseRecording('a', 'why');
  if (state === 'recording-sent') await outbox.settleRecording('a');
  return outbox;
};

describe('a word with a recording', () => {
  test('is there with its file after a restart', async () => {
    await open().add(createSpoken(), FILE);

    const reopened = open();

    expect(await reopened.list(ANN)).toEqual([createSpoken()]);
    expect(await readText(reopened)).toBe('voice');
  });

  test('is not kept at all when its file does not fit', async () => {
    const put = IDBObjectStore.prototype.put;
    let fileWrites = 0;
    spyOn(IDBObjectStore.prototype, 'put').mockImplementation(
      function putOrRefuse(this: IDBObjectStore, ...args) {
        if (this.name !== 'files') return put.apply(this, args);
        fileWrites += 1;
        throw new DOMException('full', 'QuotaExceededError');
      },
    );

    const kept = open().add(createSpoken(), FILE);

    expect(await readRejection(kept)).toMatchObject({
      message: expect.stringContaining('full'),
    });
    expect(fileWrites).toBe(1);
    expect(await open().list(ANN)).toEqual([]);
  });

  test('a write that ends after the limit leaves neither word nor file', async () => {
    const { slow, release, outbox } = await holdConnection();
    expect(await readRejection(slow.add(createSpoken(), FILE))).toMatchObject({
      message: expect.stringContaining('in time'),
    });

    release();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(await outbox.list(ANN)).toEqual([]);
    expect(await readText(outbox)).toBeNull();
  });

  test('a large file gets more time than the limit of a word', async () => {
    const { slow, release, outbox } = await holdConnection();
    const large = Object.defineProperty(new Blob(['voice']), 'size', {
      value: 20 * MEGABYTE,
    });
    const kept = slow.add(createSpoken(), large);
    await new Promise((resolve) => setTimeout(resolve, 2 * LIMIT_MS));
    release();

    await kept;

    expect(await stateOf(outbox)).toBe('waiting');
  });

  test('waits with its recording after the server has the word', async () => {
    const outbox = open();
    await outbox.add(createSpoken(), FILE);

    expect(await outbox.settleCreation('a')).toBe('settled');

    expect(await stateOf(outbox)).toBe('recording-waiting');
    expect(await readText(outbox)).toBe('voice');
  });

  test('the files that wait take 500 MB at most, sent ones do not count', async () => {
    const outbox = open();
    const large = (id: string) =>
      createSpoken({
        id,
        recording: createRecording({ sizeBytes: 300 * MEGABYTE }),
      });
    await outbox.add(large('a'), FILE);

    const bigFile = Object.defineProperty(new Blob(['x']), 'size', {
      value: 250 * MEGABYTE,
    });
    const refused = outbox.add(large('c'), bigFile);
    expect(await readRejection(refused)).toMatchObject({
      message: expect.stringContaining('all the space'),
    });
    await outbox.settleCreation('a');
    await outbox.settleRecording('a');

    await outbox.add(large('c'), bigFile);
    await outbox.add(large('c'), bigFile);
    expect(await stateOf(outbox, 'c')).toBe('waiting');
  });
});

describe('the states of a recording', () => {
  test.each([
    ['waiting', 'waiting'],
    ['recording-waiting', 'recording-refused'],
    ['recording-refused', 'recording-refused'],
    ['recording-sent', 'recording-sent'],
  ] as const)('a refusal of %s gives %s', async (from, to) => {
    const outbox = await openWith(from);

    await outbox.refuseRecording('a', 'why');

    expect(await stateOf(outbox)).toBe(to);
  });

  test('a success ends the wait', async () => {
    const outbox = await openWith('recording-waiting');

    await outbox.settleRecording('a');

    expect(await stateOf(outbox)).toBe('recording-sent');
  });

  test('another try forgets the reason', async () => {
    const outbox = await openWith('recording-refused');

    await outbox.retry('a');

    const [item] = await outbox.list(ANN);
    expect(item).toMatchObject({
      state: 'recording-waiting',
      recording: { reason: null },
    });
  });

  test('a removal drops the file and keeps the id', async () => {
    const outbox = await openWith('recording-waiting');
    await outbox.startAttach('a', 7);

    expect(await outbox.removeRecording('a')).toBe(true);

    expect(await outbox.list(ANN)).toEqual([
      {
        state: 'recording-removed',
        id: 'a',
        owner: ANN,
        mediaId: 'media-a',
        lastAttachAt: 7,
      },
    ]);
    expect(await readText(outbox)).toBeNull();
  });

  test.each(['recording-refused', 'recording-sent'] as const)(
    'a removal of %s is noted for the server',
    async (state) => {
      const outbox = await openWith(state);

      await outbox.removeRecording('a');

      expect(await stateOf(outbox)).toBe('recording-removed');
    },
  );

  test('a note of a deletion drops the file', async () => {
    const outbox = await openWith('waiting');

    await outbox.noteDeletion({ id: 'a', owner: ANN, lastCreationAt: 5 });

    expect(await stateOf(outbox)).toBe('discarded');
    expect(await readText(outbox)).toBeNull();
  });

  test('a deletion of the word drops the file', async () => {
    const outbox = await openWith('recording-waiting');

    await outbox.discard('a');

    expect(await stateOf(outbox)).toBe('discarded');
    expect(await readText(outbox)).toBeNull();
  });
});

describe('a removal before the server is known to have the word', () => {
  test('lets the word go without its recording', async () => {
    const outbox = await openWith('waiting');

    expect(await outbox.removeRecording('a')).toBe(true);

    expect(await readText(outbox)).toBeNull();
    await outbox.settleCreation('a');
    expect(await outbox.list(ANN)).toEqual([]);
  });
});

describe('who counts a recording', () => {
  test.each([
    ['waiting', true],
    ['recording-waiting', true],
    ['recording-refused', true],
    ['recording-sent', false],
  ] as const)(
    'a recording in %s counts as not sent: %s',
    async (state, isCounted) => {
      const outbox = await openWith(state);

      expect(await outbox.hasUnsent()).toBe(isCounted);
    },
  );

  test.each([
    ['waiting', null],
    ['recording-waiting', 'recording-removed'],
    ['recording-refused', 'recording-removed'],
    ['recording-sent', 'recording-sent'],
  ] as const)('a sign-out that gives up %s leaves %s', async (state, left) => {
    const outbox = await openWith(state);

    await outbox.removeUnsent(ANN);

    expect(await stateOf(outbox)).toBe(left);
    const hasFile = (await readText(outbox)) !== null;
    expect(hasFile).toBe(state === 'recording-sent');
  });

  test('the end of a session removes only what the server has', async () => {
    const outbox = await openWith('recording-sent');
    await outbox.add(createSpoken({ id: 'b' }), FILE);

    await outbox.removeSent();

    expect((await outbox.list(ANN)).map(({ id }) => id)).toEqual(['b']);
    expect(await readText(outbox, 'a')).toBeNull();
    expect(await readText(outbox, 'b')).toBe('voice');
  });
});

describe('the first version of the database', () => {
  const openFirstVersion = async () => {
    const database = await openDB('vocabu-outbox', 1, {
      upgrade: (created) => {
        created.createObjectStore('items', { keyPath: 'id' });
      },
    });
    database.addEventListener('versionchange', () => database.close());
    return database;
  };

  test('a word that waits there is still sent', async () => {
    const { recording: _, ...old } = createItem();
    await (await openFirstVersion()).put('items', old);

    const outbox = open();

    expect(await outbox.list(ANN)).toEqual([createItem()]);
    expect(await outbox.startCreation('a', 5)).toMatchObject({ id: 'a' });
    expect(await outbox.settleCreation('a')).toBe('settled');
    expect(await outbox.list(ANN)).toEqual([]);
  });
});
