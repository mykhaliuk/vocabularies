import { beforeEach, describe, expect, spyOn, test } from 'bun:test';
import 'fake-indexeddb/auto';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { ref, shallowRef } from 'vue';
import { OWNER_HEADER, hashOwner } from '~/shared/entry-owner';
import { ForeignAnswerError, createOutboxSender } from '~/utils/outbox-sender';
import { createOutboxStore, isUnsent } from '~/utils/outbox-store';
import { waitAtMost, withTimeLimit } from '~/utils/time-limit';
import type { WordDraft } from '~/utils/outbox-store';

const ANN = 'ann@example.com';
const BOB = 'bob@example.com';

interface Request {
  url: string;
  method: string;
  owner: string | undefined;
}

let owner: string | null;
let ownerAfterProbe: string | null;
let session: 'in' | 'out' | 'leaving';
let revision: number;
let probes: number;
let requests: Request[];
let answer: () => Promise<unknown>;
let onProbe: () => void;

const record = (url: string, options: Record<string, unknown>) => {
  const headers = options.headers as Record<string, string>;
  requests.push({
    url,
    method: String(options.method),
    owner: headers[OWNER_HEADER],
  });
};

const fetchApi = async (url: string, options: Record<string, unknown>) => {
  record(url, options);
  return answer();
};

Object.assign(globalThis, {
  indexedDB: new IDBFactory(),
  ref,
  shallowRef,
  createOutboxStore,
  createOutboxSender,
  ForeignAnswerError,
  isUnsent,
  waitAtMost,
  withTimeLimit,
  $fetch: fetchApi,
  readDeviceSession: () => session,
  readSessionRevision: () => revision,
  readKeptAccount: async () =>
    session === 'in' && owner ? { email: owner } : null,
  probeSession: async () => {
    probes += 1;
    onProbe();
    owner = ownerAfterProbe;
  },
  keepWordChange: async (send: () => Promise<unknown>) => send(),
  forgetWord: async () => {},
  useEntryRemoval: () => ({ notifyRemoved: () => {} }),
  useState: () => ref([]),
  wordsReading: ref('idle'),
  readAllWords: async () => {},
  readFirstWords: async () => {},
  leaveAfterRefusal: async () => {},
});

const {
  deleteUnsentWords,
  hasUnsentWords,
  identifyAuthor,
  keepNewWord,
  requestDeletion,
  sendBeforeSignOut,
  sendWaitingWords,
  waitForSending,
  waitingWords,
} = await import('../../composables/useWaitingWords');

const createDraft = (): WordDraft => ({
  id: crypto.randomUUID(),
  word: 'bapple',
  gloss: null,
  story: null,
  sid: null,
  speaker: null,
  saidAt: '2026-01-02',
});

const accept = async () => ({
  entry: { id: 'x', createdAt: '2026-01-02T10:00:00.000Z' },
  media: null,
});
const refuse = async () => {
  throw new Error('no network');
};

beforeEach(async () => {
  await sendWaitingWords();
  owner = ANN;
  ownerAfterProbe = null;
  session = 'in';
  revision = 1;
  answer = refuse;
  onProbe = () => {};
  for (const person of [ANN, BOB]) await deleteUnsentWords(person);
  await sendWaitingWords();
  requests = [];
  probes = 0;
});

describe('who a word belongs to', () => {
  test('a word waits for its author and names them', async () => {
    await keepNewWord(createDraft(), await identifyAuthor());
    await sendWaitingWords();

    expect(waitingWords.value.map((word) => word.owner)).toEqual([ANN]);
    expect(requests[0]?.owner).toBe(await hashOwner(ANN));
  });

  test('a form that Ann opened keeps nothing for Bob', async () => {
    const author = await identifyAuthor();
    owner = BOB;

    await expect(keepNewWord(createDraft(), author)).rejects.toThrow('another');

    expect(await hasUnsentWords()).toBe(false);
    expect(requests).toEqual([]);
  });

  test('an unknown author is not replaced by a person who signed in later', async () => {
    owner = null;
    const author = await identifyAuthor();
    owner = BOB;
    revision += 1;

    await expect(keepNewWord(createDraft(), author)).rejects.toThrow('another');

    expect(requests).toEqual([]);
  });

  test('an author who stays unknown gets the direct way', async () => {
    owner = null;
    answer = accept;

    await keepNewWord(createDraft(), await identifyAuthor());

    expect(await hasUnsentWords()).toBe(false);
    expect(requests).toEqual([
      { url: '/api/entries', method: 'POST', owner: undefined },
    ]);
  });

  test('a round asks once for an account that was lost', async () => {
    await keepNewWord(createDraft(), await identifyAuthor());
    await sendWaitingWords();
    owner = null;
    ownerAfterProbe = ANN;
    answer = accept;

    await sendWaitingWords();

    expect(probes).toBe(1);
    expect(await hasUnsentWords()).toBe(false);
  });
});

describe('a device without storage', () => {
  test('does not hold the person at sign-out', async () => {
    await keepNewWord(createDraft(), await identifyAuthor());
    await sendWaitingWords();
    const getAll = spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(
      () => {
        throw new Error('blocked');
      },
    );

    expect(await sendBeforeSignOut()).toBeNull();
    getAll.mockRestore();
  });
});

describe('a round', () => {
  test('a read of the words waits until the round is over', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    answer = async () => {
      await held;
      return accept();
    };
    await keepNewWord(createDraft(), await identifyAuthor());
    let hasWaited = false;
    const waiting = waitForSending().then(() => {
      hasWaited = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(hasWaited).toBe(false);

    release();
    await waiting;

    expect(await hasUnsentWords()).toBe(false);
  });

  test('a word that is kept during a round goes out right after it', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    answer = async () => {
      await held;
      return accept();
    };
    await keepNewWord(createDraft(), await identifyAuthor());
    await new Promise((resolve) => setTimeout(resolve, 50));
    await keepNewWord(createDraft(), await identifyAuthor());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requests).toHaveLength(1);

    release();
    await waitForSending();

    expect(requests).toHaveLength(2);
    expect(await hasUnsentWords()).toBe(false);
  });

  test('sign-out counts what the server did not take, refused words too', async () => {
    answer = async () => {
      throw Object.assign(new Error('bad request'), { status: 400 });
    };
    await keepNewWord(createDraft(), await identifyAuthor());
    await sendWaitingWords();
    answer = refuse;
    await keepNewWord(createDraft(), await identifyAuthor());

    expect(await sendBeforeSignOut()).toEqual({ owner: ANN, count: 2 });
  });

  test('a deletion that the device cannot note is not reported as done', async () => {
    const draft = createDraft();
    await keepNewWord(draft, await identifyAuthor());
    await sendWaitingWords();
    requests = [];
    const put = spyOn(IDBObjectStore.prototype, 'put').mockImplementation(
      () => {
        throw new Error('broken');
      },
    );

    const outcome = await requestDeletion(draft.id);

    put.mockRestore();
    expect(outcome).toBe('failed');
    expect(requests).toEqual([]);
  });
});
