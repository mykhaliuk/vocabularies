import { beforeEach, describe, expect, spyOn, test } from 'bun:test';
import 'fake-indexeddb/auto';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { createOutboxStore } from '~/utils/outbox-store';
import type { UnsentWord } from '~/utils/outbox-store';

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

  test('a write that fails is not reported as kept', async () => {
    const put = spyOn(IDBObjectStore.prototype, 'put').mockImplementation(
      () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    );

    const kept = open().add(createItem());

    await expect(kept).rejects.toThrow('full');
    put.mockRestore();
  });

  test('a write that ends after the limit is taken back', async () => {
    const { slow, release, outbox } = await holdConnection();
    await expect(slow.add(createItem())).rejects.toThrow('in time');

    release();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(await outbox.list('ann@example.com')).toEqual([]);
  });

  test('a newer write stays when a late one is taken back', async () => {
    const { slow, release, outbox } = await holdConnection();
    await expect(slow.add(createItem())).rejects.toThrow('in time');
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
