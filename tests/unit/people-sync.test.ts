import { beforeEach, describe, expect, spyOn, test } from 'bun:test';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { ref, watch } from 'vue';
import { readFailure } from '~/utils/outbox-sender';
import { withTimeLimit } from '~/utils/time-limit';
import * as wordStore from '~/utils/word-store';
import type { EntryView, FeedEntryView } from '~/server/utils/entry-view';
import type { PersonView } from '~/server/utils/speaker-view';

const MIRA: PersonView = {
  id: 'mira',
  name: 'Mira',
  rel: null,
  birthday: null,
  tone: 'rose',
  wordCount: 1,
};
const RENAMED = { ...MIRA, name: 'Mirabelle' };
const WITH_BIRTHDAY = { ...MIRA, birthday: '2024-09-10' };

const createWord = (minute: number, person: PersonView): FeedEntryView => ({
  id: `word-${minute}`,
  word: `word ${minute}`,
  gloss: null,
  speaker: {
    name: person.name,
    rel: person.rel,
    birthday: person.birthday,
    tone: person.tone,
  },
  sid: person.id,
  saidAt: '2026-01-01',
  story: null,
  collection: null,
  createdAt: `2026-01-01T00:0${minute}:00.000Z`,
  updatedAt: `2026-01-01T00:0${minute}:00.000Z`,
  media: null,
});

let session: 'in' | 'out';
let people: PersonView[];
let listed: PersonView[] | null;
let requests: string[];
let onRequest: (path: string, method: string) => Promise<void>;
let refusals: number;

const readAnswer = (path: string, cursor: string | undefined) => {
  if (path === '/api/speakers') return { speakers: listed ?? people };
  const present = people.find(({ id }) => id === 'mira') ?? MIRA;
  const words = [createWord(2, present), createWord(1, present)];
  const isFirst = cursor === undefined;
  return isFirst
    ? {
        entries: words.slice(0, 1),
        nextCursor: wordStore.cursorOf(words[0] as FeedEntryView),
      }
    : { entries: words.slice(1), nextCursor: null };
};

const fetchApi = async (
  path: string,
  options: { method?: string; query?: { cursor?: string } } = {},
) => {
  const { method = 'GET', query } = options;
  const cursor = query?.cursor;
  requests.push(`${method} ${path}${cursor ? ' next' : ''}`);
  const answer = method === 'GET' ? readAnswer(path, cursor) : null;
  await onRequest(`${path}${cursor ? ' next' : ''}`, method);
  return answer;
};

Object.assign(globalThis, {
  indexedDB: new IDBFactory(),
  ref,
  watch,
  ...wordStore,
  withTimeLimit,
  readFailure,
  $fetch: fetchApi,
  readDeviceSession: () => session,
  isEraseOwed: () => false,
  oweErase: () => 'note',
  settleErase: () => {},
  giveMomentsUpForWords: async () => {},
  waitForSending: async () => {},
  probeSession: async () => {},
  useCompose: () => ({ isOpen: ref(false) }),
  closePrivateScreen: async () => {
    refusals += 1;
  },
});

const words = await import('../../composables/useWords');
Object.assign(globalThis, words);
const changes = await import('../../composables/usePeople');

const PAGES = ['GET /api/entries', 'GET /api/entries next'];
const PEOPLE = 'GET /api/speakers';

const settle = async () => {
  for (let quiet = 0; quiet < 5; quiet++) {
    const count = requests.length;
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (requests.length !== count) quiet = 0;
  }
};

const readNames = async () => {
  const kept = await words.readKeptFeed(100, null);
  return kept?.words.map(({ speaker }) => speaker?.name);
};

const failure = (status: number) =>
  Object.assign(new Error(`status ${status}`), { status });

beforeEach(async () => {
  spyOn(console, 'error').mockImplementation(() => {});
  session = 'in';
  people = [MIRA];
  listed = null;
  refusals = 0;
  requests = [];
  onRequest = async () => {};
  await words.eraseKeptWords('note');
  await words.readAllWords();
  await settle();
  requests = [];
});

describe('the list of the people', () => {
  test('comes after the words of a full read', async () => {
    people = [RENAMED];
    await words.readAllWords();
    expect(requests).toEqual(PAGES);
    await settle();
    expect(requests).toEqual([...PAGES, PEOPLE]);
    expect(await words.readKeptPeople()).toEqual([RENAMED]);
  });

  test('that fails does not fail the words', async () => {
    onRequest = async (path) => {
      if (path === '/api/speakers') throw failure(500);
    };
    await words.readAllWords();
    await settle();
    expect(words.wordsReading.value).toBe('idle');
    expect(await words.readKeptPeople()).toEqual([MIRA]);
  });

  test('is asked again when a person changed meanwhile', async () => {
    let hasChanged = false;
    onRequest = async (path) => {
      if (path !== '/api/speakers' || hasChanged) return;
      hasChanged = true;
      people = [RENAMED];
      await words.keepChangedPerson(RENAMED, await words.readKeptEpoch());
    };
    expect(await words.readPeople()).toEqual([RENAMED]);
    expect(requests).toEqual([PEOPLE, PEOPLE]);
  });

  test('is not asked for after the end of the session', async () => {
    session = 'out';
    expect(await words.readPeople()).toBeNull();
    expect(requests).toEqual([]);
    expect(refusals).toBe(1);
  });
});

describe('the words follow the people', () => {
  test('a list that agrees with the words reads nothing more', async () => {
    await words.readPeople();
    await settle();
    expect(requests).toEqual([PEOPLE]);
  });

  test('a list that knows a newer name starts one full read', async () => {
    people = [RENAMED];
    await words.readPeople();
    await settle();
    expect(requests).toEqual([PEOPLE, ...PAGES, PEOPLE]);
    expect(await readNames()).toEqual(['Mirabelle', 'Mirabelle']);
  });

  test('a birthday from another device reaches the words too', async () => {
    people = [WITH_BIRTHDAY];
    await words.readPeople();
    await settle();
    const kept = await words.readKeptFeed(100, null);
    expect(kept?.words.map(({ speaker }) => speaker?.birthday)).toEqual([
      '2024-09-10',
      '2024-09-10',
    ]);
  });

  test('a server whose list never agrees gets one full read for each question', async () => {
    listed = [RENAMED];
    await words.readPeople();
    await settle();
    expect(requests).toEqual([PEOPLE, ...PAGES, PEOPLE]);
  });

  test('a change of a word does not wait for the words that follow it', async () => {
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    onRequest = async (path) => {
      if (path === '/api/entries') await held;
    };
    const answer = await words.keepWordChange(
      async () => {
        await words.keepChangedPerson(RENAMED, await words.readKeptEpoch());
        return 'accepted';
      },
      async () => {},
    );
    expect(answer).toBe('accepted');
    release();
    await settle();
  });

  test('a full read that failed is started again by the next list', async () => {
    people = [RENAMED];
    onRequest = async (path) => {
      if (path === '/api/entries next') throw failure(500);
    };
    await words.readPeople();
    await settle();
    expect(await readNames()).toEqual(['Mirabelle', 'Mira']);

    onRequest = async () => {};
    await words.readPeople();
    await settle();
    expect(await readNames()).toEqual(['Mirabelle', 'Mirabelle']);
  });

  test.each([
    ['accepted', null],
    ['answered with 404', 404],
  ])('a removal that is %s reads all the words', async (_name, status) => {
    onRequest = async (_path, method) => {
      if (method === 'DELETE' && status) throw failure(status);
    };
    const { failure: reason } = await changes.removePerson('mira');
    await settle();
    expect(reason).toBeNull();
    expect(requests.slice(0, 3)).toEqual([
      'DELETE /api/speakers/mira',
      ...PAGES,
    ]);
  });

  test('a late answer to a word from before a new name is corrected', async () => {
    const old: EntryView = createWord(1, MIRA);
    await words.keepWordChange(
      async () => {
        people = [RENAMED];
        await words.keepChangedPerson(RENAMED, await words.readKeptEpoch());
        return old;
      },
      (store, answer, epoch) => store.changeWord(answer, epoch),
    );
    await settle();
    expect(requests).toEqual([...PAGES, PEOPLE]);
    expect(await readNames()).toEqual(['Mirabelle', 'Mirabelle']);
  });

  test('a late answer is also corrected when another tab made the change', async () => {
    const otherTab = wordStore.createWordStore({
      isEraseOwed: () => false,
      onOutdatedDisk: () => {},
      onFullDisk: () => {},
      onChange: () => {},
    });
    await words.keepWordChange(
      async () => {
        people = [RENAMED];
        await otherTab.changePerson(RENAMED, await words.readKeptEpoch());
        return createWord(1, MIRA);
      },
      (store, answer, epoch) => store.changeWord(answer, epoch),
    );
    await settle();
    expect(await readNames()).toEqual(['Mirabelle', 'Mirabelle']);
  });

  test('a change of a word without a change of people reads nothing', async () => {
    await words.keepWordChange(
      async () => createWord(1, MIRA),
      (store, answer, epoch) => store.changeWord(answer, epoch),
    );
    await settle();
    expect(requests).toEqual([]);
  });

  test('a removal during a full read reads the words once more', async () => {
    let hasRemoved = false;
    onRequest = async (path) => {
      if (path !== '/api/entries next' || hasRemoved) return;
      hasRemoved = true;
      await words.keepRemovedPerson('nobody', await words.readKeptEpoch());
    };
    await words.readAllWords();
    await settle();
    const firstPages = requests.filter((line) => line === PAGES[0]);
    expect(firstPages).toHaveLength(2);
  });

  test('a second wish for all the words during a full read adds none', async () => {
    const reading = words.readAllWords();
    await words.readAllWords();
    await reading;
    await settle();
    expect(requests).toEqual([...PAGES, PEOPLE]);
  });
});

describe('a change of a person', () => {
  const fields = { name: 'Mirabelle' };

  test.each([
    ['no answer', undefined, 'unconfirmed'],
    ['a person who is gone', 404, 'gone'],
  ])(
    'with %s keeps the name and asks for the list',
    async (_name, status, reason) => {
      onRequest = async (_path, method) => {
        if (method === 'PATCH') {
          throw status ? failure(status) : new TypeError('no network');
        }
      };
      const outcome = await changes.changePerson('mira', fields);
      expect(outcome).toMatchObject({ person: null, failure: reason });
      await outcome.listRead;
      expect(requests).toEqual(['PATCH /api/speakers/mira', PEOPLE]);
      expect(await readNames()).toEqual(['Mira', 'Mira']);
    },
  );

  test('that the server took without an answer reaches the words', async () => {
    onRequest = async (_path, method) => {
      if (method !== 'PATCH') return;
      people = [RENAMED];
      throw new TypeError('the answer was lost');
    };
    const { listRead } = await changes.changePerson('mira', fields);
    await listRead;
    await settle();
    expect(await words.readKeptPeople()).toEqual([RENAMED]);
    expect(await readNames()).toEqual(['Mirabelle', 'Mirabelle']);
  });
});
