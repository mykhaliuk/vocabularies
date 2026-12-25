import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import 'fake-indexeddb/auto';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { createWordStore, cursorOf } from '~/utils/word-store';
import type { FeedEntryView, MediaView } from '~/server/utils/entry-view';

const noStorage = {
  open: () => {
    throw new Error('blocked');
  },
} as unknown as IDBFactory;

const MOMENT = { mediaId: 'm', kind: 'audio', status: 'ready' } as MediaView;

const at = (minute: number) =>
  `2026-01-01T00:${String(minute).padStart(2, '0')}:00.000Z`;

const createWord = (
  minute: number,
  changes: Partial<FeedEntryView> = {},
): FeedEntryView => ({
  id: `id-${String(minute).padStart(2, '0')}`,
  word: `word ${minute}`,
  gloss: null,
  speaker: null,
  sid: null,
  saidAt: '2026-01-01',
  story: null,
  collection: null,
  createdAt: at(minute),
  updatedAt: at(minute),
  media: null,
  ...changes,
});

const newestFirst = (...minutes: number[]) =>
  minutes.sort((a, b) => b - a).map((minute) => createWord(minute));

const pageOf = (words: FeedEntryView[], hasNext: boolean) => ({
  entries: words,
  nextCursor: hasNext ? cursorOf(words.at(-1) as FeedEntryView) : null,
});

const createTestStore = (owed = { value: false }) => {
  let changes = 0;
  let outdated = 0;
  let full = 0;
  const store = createWordStore({
    isEraseOwed: () => owed.value,
    onChange: () => {
      changes += 1;
    },
    onOutdatedDisk: () => {
      outdated += 1;
    },
    onFullDisk: () => {
      full += 1;
    },
    limitMs: 400,
  });
  return {
    ...store,
    countChanges: () => changes,
    countOutdated: () => outdated,
    countFull: () => full,
  };
};

type Store = ReturnType<typeof createTestStore>;

const readIds = async (store: Store) => {
  const { words } = await store.readFeed(1000, null);
  return words.map(({ id }) => id);
};

const fill = async (store: Store, words: FeedEntryView[], hasNext = false) => {
  const asked = await store.readCopy();
  return store.writePage(pageOf(words, hasNext), {
    cursor: null,
    asked,
    isWholeRead: false,
  });
};

const originalFactory = globalThis.indexedDB;
let errors: ReturnType<typeof spyOn>;

beforeEach(() => {
  errors = spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  globalThis.indexedDB = originalFactory;
  errors.mockRestore();
});

describe.each([
  ['the database', () => new IDBFactory()],
  ['the memory of the page', () => noStorage],
])('words in %s', (place, createFactory) => {
  let store: Store;

  beforeEach(() => {
    globalThis.indexedDB = createFactory();
    store = createTestStore();
  });

  // Or the tests of the database would pass in the memory.
  afterEach(() => {
    const isInMemory = errors.mock.calls.length > 0;
    expect(isInMemory).toBe(place !== 'the database');
  });

  test('a page comes back newest first, also with equal times', async () => {
    const twins = [
      createWord(5, { id: 'b' }),
      createWord(5, { id: 'a' }),
      createWord(1),
    ];
    await fill(store, twins);
    expect(await readIds(store)).toEqual(['b', 'a', 'id-01']);
  });

  test('a page removes the kept words that it does not have', async () => {
    await fill(store, newestFirst(1, 2, 3, 4, 5));
    await fill(store, newestFirst(3, 5, 6), true);
    expect(await readIds(store)).toEqual([
      'id-06',
      'id-05',
      'id-03',
      'id-02',
      'id-01',
    ]);
  });

  test('a later page touches only its own window', async () => {
    await fill(store, newestFirst(1, 2, 3, 4, 5));
    const asked = await store.readCopy();
    await store.writePage(pageOf(newestFirst(2), true), {
      cursor: cursorOf(createWord(4)),
      asked,
      isWholeRead: false,
    });
    expect(await readIds(store)).toEqual(['id-05', 'id-04', 'id-02', 'id-01']);
  });

  test('the last page removes everything after it', async () => {
    await fill(store, newestFirst(1, 2, 3, 4));
    const asked = await store.readCopy();
    await store.writePage(pageOf([], false), {
      cursor: cursorOf(createWord(3)),
      asked,
      isWholeRead: true,
    });
    expect(await readIds(store)).toEqual(['id-04', 'id-03']);
  });

  test('a first page without a next one makes the copy complete', async () => {
    await fill(store, []);
    expect(await store.readFeed(20, null)).toEqual({
      words: [],
      hasMore: false,
      isComplete: true,
    });
  });

  test('a copy is complete only after a whole read', async () => {
    await fill(store, newestFirst(3, 4), true);
    const readRest = async (isWholeRead: boolean) => {
      const asked = await store.readCopy();
      await store.writePage(pageOf(newestFirst(1, 2), false), {
        cursor: cursorOf(createWord(3)),
        asked,
        isWholeRead,
      });
      return (await store.readCopy()).isComplete;
    };
    expect(await readRest(false)).toBe(false);
    expect(await readRest(true)).toBe(true);
  });

  test('a first page that does not reach the kept words leaves a hole', async () => {
    await fill(store, newestFirst(1, 2));
    await fill(store, newestFirst(2, 3), true);
    expect((await store.readCopy()).isComplete).toBe(true);

    const { epoch } = await store.readCopy();
    await store.addWord(createWord(30), epoch);
    await fill(store, newestFirst(28, 29, 30), true);
    expect((await store.readCopy()).isComplete).toBe(false);
  });

  test('a late answer to a creation does not replace a newer word', async () => {
    await fill(store, [createWord(1, { word: 'newer', updatedAt: at(9) })]);
    const { epoch } = await store.readCopy();

    await store.addWord(createWord(1), epoch);

    expect((await store.readWord('id-01'))?.word).toBe('newer');
  });

  test('a page from before a change is stale', async () => {
    await fill(store, newestFirst(1, 2));
    const asked = await store.readCopy();
    await store.removeWord('id-02', asked.epoch);
    const outcome = await store.writePage(pageOf(newestFirst(1, 2), false), {
      cursor: null,
      asked,
      isWholeRead: false,
    });
    expect(outcome).toBe('stale');
    expect(await store.writeReadWord(createWord(2), asked)).toBe('stale');
    expect(await readIds(store)).toEqual(['id-01']);
  });

  test('a change without a body makes older answers stale too', async () => {
    const asked = await store.readCopy();
    await store.noteChange(asked.epoch);
    expect(await store.writeReadWord(createWord(1), asked)).toBe('stale');
  });

  test('two reads do not reject each other', async () => {
    const asked = await store.readCopy();
    await fill(store, newestFirst(1));
    expect(await store.writeReadWord(createWord(1), asked)).toBe('kept');
  });

  test('the answer to a change does not bring back a deleted word', async () => {
    await fill(store, newestFirst(1, 2));
    const { epoch } = await store.readCopy();
    await store.removeWord('id-02', epoch);
    await store.changeWord(createWord(2, { updatedAt: at(9) }), epoch);
    expect(await readIds(store)).toEqual(['id-01']);
  });

  test('the older of two changes loses', async () => {
    await fill(store, newestFirst(1));
    const { epoch } = await store.readCopy();
    const newer = createWord(1, { word: 'newer', updatedAt: at(9) });
    const older = createWord(1, { word: 'older', updatedAt: at(8) });
    await store.changeWord(newer, epoch);
    await store.changeWord(older, epoch);
    expect((await store.readWord('id-01'))?.word).toBe('newer');
  });

  test('a changed text keeps the present moment', async () => {
    await fill(store, [createWord(1, { media: MOMENT })]);
    const { epoch } = await store.readCopy();
    await store.removeMoment('id-01', epoch);
    await store.changeWord(
      createWord(1, { word: 'new', media: MOMENT }),
      epoch,
    );
    expect(await store.readWord('id-01')).toMatchObject({
      word: 'new',
      media: null,
    });
  });

  test('a late removal does not touch the recording that replaced it', async () => {
    await fill(store, [createWord(1, { media: MOMENT })]);
    const { epoch } = await store.readCopy();

    await store.removeMoment('id-01', epoch, 'another');
    expect((await store.readWord('id-01'))?.media).toEqual(MOMENT);

    await store.removeMoment('id-01', epoch, MOMENT.mediaId);
    expect((await store.readWord('id-01'))?.media).toBeNull();
  });

  test('a recording that was sent does not replace its own ready state', async () => {
    const sent = { ...MOMENT, status: 'processing' } as MediaView;
    await fill(store, [createWord(1), createWord(2, { media: MOMENT })]);
    const { epoch } = await store.readCopy();

    await store.showMoment('id-01', sent, epoch);
    await store.showMoment('id-02', sent, epoch);

    expect((await store.readWord('id-01'))?.media).toEqual(sent);
    expect((await store.readWord('id-02'))?.media).toEqual(MOMENT);
  });

  test('a single word does not enter an incomplete copy', async () => {
    await fill(store, newestFirst(8, 9), true);
    await store.writeReadWord(createWord(1), await store.readCopy());
    expect(await readIds(store)).toEqual(['id-09', 'id-08']);

    await fill(store, newestFirst(8, 9));
    await store.writeReadWord(createWord(1), await store.readCopy());
    expect(await readIds(store)).toEqual(['id-09', 'id-08', 'id-01']);
  });

  test('a feed is read through the last word that is on the screen', async () => {
    await fill(store, newestFirst(1, 2, 3, 4, 5));
    const page = await store.readFeed(1, createWord(3));
    expect(page.words.map(({ id }) => id)).toEqual(['id-05', 'id-04', 'id-03']);
    expect(page.hasMore).toBe(true);
  });

  test('nothing from before an erase is written after it', async () => {
    await fill(store, newestFirst(1));
    const asked = await store.readCopy();
    await store.eraseAll(() => {});
    const page = pageOf(newestFirst(1), false);
    const options = { cursor: null, asked, isWholeRead: true };
    expect(await store.writePage(page, options)).toBe('erased');
    expect(await store.addWord(createWord(1), asked.epoch)).toBe('erased');
    await store.writeAccount(
      { email: 'a@x', displayName: null, hasAvatar: false, avatarId: null },
      asked.epoch,
    );
    expect(await readIds(store)).toEqual([]);
    expect(await store.readAccount()).toBeNull();
    expect((await store.readCopy()).isComplete).toBe(false);
  });

  test('the account of another person is told and not mixed', async () => {
    const first = {
      email: 'a@x',
      displayName: 'A',
      hasAvatar: false,
      avatarId: null,
    };
    const { epoch } = await store.readCopy();
    expect(await store.writeAccount(first, epoch)).toBe('kept');
    expect(
      await store.writeAccount({ ...first, displayName: 'B' }, epoch),
    ).toBe('kept');

    const second = { ...first, email: 'b@x' };
    expect(await store.writeAccount(second, epoch)).toBe('other');
    expect(await store.readAccount()).toMatchObject({
      email: 'a@x',
      displayName: 'B',
    });
    expect(await store.writeAccount(first, 'before an erase')).toBe('erased');
  });
});

describe('a device that gives no storage', () => {
  test('a second page of the app sees the words of the first', async () => {
    globalThis.indexedDB = new IDBFactory();
    await fill(createTestStore(), newestFirst(1, 2));
    expect(await readIds(createTestStore())).toEqual(['id-02', 'id-01']);
  });

  test('an open that never answers does not stop the app', async () => {
    globalThis.indexedDB = {
      open: () => ({ addEventListener: () => {} }),
    } as unknown as IDBFactory;
    const store = createTestStore();
    await fill(store, newestFirst(1));
    expect(await readIds(store)).toEqual(['id-01']);
  });

  test('full storage keeps the words on the screen and takes new ones', async () => {
    globalThis.indexedDB = new IDBFactory();
    const store = createTestStore();
    await fill(store, newestFirst(1, 2));
    const { epoch } = await store.readCopy();
    const put = spyOn(IDBObjectStore.prototype, 'put').mockImplementation(
      () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    );
    try {
      expect(await store.addWord(createWord(3), epoch)).toBe('kept');
      expect(await readIds(store)).toEqual(['id-03', 'id-02', 'id-01']);
      expect(store.countOutdated()).toBe(1);
    } finally {
      put.mockRestore();
    }
  });

  test('a disk that stops answering is outdated after a change', async () => {
    globalThis.indexedDB = new IDBFactory();
    const store = createTestStore();
    await fill(store, newestFirst(1));
    const { epoch } = await store.readCopy();
    const remove = spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(
      function (this: IDBObjectStore) {
        // Keeps the transaction open past the limit.
        const until = Date.now() + 900;
        const hold = () => {
          if (Date.now() > until) return;
          this.get('x').addEventListener('success', hold);
        };
        hold();
        return { addEventListener: () => {} } as never;
      },
    );
    try {
      await store.removeWord('id-01', epoch);
      expect(store.countOutdated()).toBe(1);
    } finally {
      remove.mockRestore();
    }
  });

  test('parallel operations share the words that the disk still gives', async () => {
    globalThis.indexedDB = new IDBFactory();
    const store = createTestStore();
    await fill(store, newestFirst(1));
    const { epoch } = await store.readCopy();
    const put = spyOn(IDBObjectStore.prototype, 'put').mockImplementation(
      () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    );
    try {
      const outcomes = await Promise.all([
        store.addWord(createWord(2), epoch),
        store.addWord(createWord(3), epoch),
      ]);
      expect(outcomes).toEqual(['kept', 'kept']);
      expect(await readIds(store)).toEqual(['id-03', 'id-02', 'id-01']);
    } finally {
      put.mockRestore();
    }
  });

  test('a page does not see the disk while an erase is owed', async () => {
    globalThis.indexedDB = new IDBFactory();
    await fill(createTestStore(), newestFirst(1));
    const next = createTestStore({ value: true });
    expect(await readIds(next)).toEqual([]);
    await fill(next, newestFirst(7));
    expect(await readIds(next)).toEqual(['id-07']);
    expect(await readIds(createTestStore())).toEqual(['id-01']);
  });

  test('an erase that ends after its limit still reports that it is done', async () => {
    const factory = new IDBFactory();
    globalThis.indexedDB = factory;
    await fill(createTestStore(), newestFirst(1));
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let isClean = false;
    const store = createTestStore();
    const holder = await new Promise<IDBDatabase>((resolve) => {
      const request = factory.open('vocabu', 1);
      request.onsuccess = () => resolve(request.result);
    });
    const blocker = holder.transaction(['entries', 'meta'], 'readwrite');
    let isHeld = true;
    const hold = () => {
      if (!isHeld) return;
      blocker.objectStore('meta').get('copy').onsuccess = hold;
    };
    hold();
    void gate.then(() => {
      isHeld = false;
    });
    await store.eraseAll(() => {
      isClean = true;
    });
    expect(isClean).toBe(false);
    release();
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    expect(isClean).toBe(true);
    holder.close();
    expect(await readIds(createTestStore())).toEqual([]);
  });
});

describe('what the recordings need to know', () => {
  const withMoment = (minute: number, status: MediaView['status'] = 'ready') =>
    createWord(minute, { media: { ...MOMENT, mediaId: `m${minute}`, status } });

  test('names the newest ready moments, and says that the disk answered', async () => {
    globalThis.indexedDB = new IDBFactory();
    const store = createTestStore();
    await fill(store, [
      withMoment(9, 'processing'),
      withMoment(8),
      createWord(7),
      withMoment(6),
      withMoment(5),
    ]);
    const { epoch } = await store.readCopy();
    expect(await store.readMoments(2)).toEqual({
      epoch,
      isOnDisk: true,
      isComplete: true,
      newestFirst: ['m8', 'm6'],
    });
    expect(await store.readEpoch()).toEqual({ epoch, isOnDisk: true });
  });

  test('an owed erase takes the answer away from the disk', async () => {
    globalThis.indexedDB = new IDBFactory();
    const owed = { value: false };
    const store = createTestStore(owed);
    await fill(store, [withMoment(1)]);
    owed.value = true;
    const answer = await store.readMoments(5);
    expect(answer.isOnDisk).toBe(false);
    expect(answer.newestFirst).toEqual([]);
    expect((await store.readEpoch()).isOnDisk).toBe(false);
  });

  test('a disk that stops answering is not taken for another session', async () => {
    globalThis.indexedDB = new IDBFactory();
    const store = createTestStore();
    await fill(store, [withMoment(1)]);
    globalThis.indexedDB = noStorage;
    const get = spyOn(IDBObjectStore.prototype, 'get').mockImplementation(
      () => {
        throw new Error('gone');
      },
    );
    try {
      expect((await store.readEpoch()).isOnDisk).toBe(false);
    } finally {
      get.mockRestore();
    }
    expect(store.countFull()).toBe(0);
  });

  test('reports a full disk, also when the transaction ends for it', async () => {
    for (const failure of ['request', 'transaction']) {
      globalThis.indexedDB = new IDBFactory();
      const store = createTestStore();
      await fill(store, newestFirst(1));
      const put = spyOn(IDBObjectStore.prototype, 'put').mockImplementation(
        function fail(this: IDBObjectStore) {
          if (failure === 'request') {
            throw new DOMException('full', 'QuotaExceededError');
          }
          Object.defineProperty(this.transaction, 'error', {
            value: new DOMException('full', 'QuotaExceededError'),
          });
          throw new DOMException('cancelled', 'AbortError');
        } as never,
      );
      try {
        await fill(store, newestFirst(1, 2));
      } finally {
        put.mockRestore();
      }
      expect(store.countFull()).toBe(1);
    }
  });
});
