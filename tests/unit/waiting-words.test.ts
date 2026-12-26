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
import { ref, shallowRef } from 'vue';
import { OWNER_HEADER, hashOwner } from '~/shared/entry-owner';
import { isQuotaError } from '~/utils/device-database';
import * as outboxSender from '~/utils/outbox-sender';
import * as outboxStore from '~/utils/outbox-store';
import { createRecordingSender } from '~/utils/recording-sender';
import { waitAtMost, withTimeLimit } from '~/utils/time-limit';
import type { WordDraft } from '~/utils/outbox-store';

const ANN = 'ann@example.com';
const BOB = 'bob@example.com';

interface Request {
  url: string;
  method: string;
  owner: string | undefined;
  speaker: unknown;
}

let owner: string | null;
let ownerAfterProbe: string | null;
let session: 'in' | 'out' | 'leaving';
let revision: number;
let probes: number;
let requests: Request[];
let answer: () => Promise<unknown>;
let onProbe: () => void;
let copiesGivenUp: number;

const record = (url: string, options: Record<string, unknown>) => {
  const headers = options.headers as Record<string, string>;
  requests.push({
    url,
    method: String(options.method),
    owner: headers[OWNER_HEADER],
    speaker: (options.body as { speaker?: unknown } | undefined)?.speaker,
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
  ...outboxStore,
  ...outboxSender,
  createRecordingSender,
  isQuotaError,
  readMp4DurationSec: async () => 1.5,
  giveMomentsUpForWords: async () => {
    copiesGivenUp += 1;
  },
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
  readKeptWord: async () => null,
  readKeptFeed: async () => ({ isComplete: true }),
});

const outboxOfPage = await import('../../composables/useOutbox');
Object.assign(globalThis, outboxOfPage);
const recordings = await import('../../composables/useWaitingRecordings');
Object.assign(globalThis, recordings);
const words = await import('../../composables/useWaitingWords');
Object.assign(globalThis, words);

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
} = words;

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

const readRejection = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => error,
  );

afterEach(() => {
  mock.restore();
});

beforeEach(async () => {
  await sendWaitingWords();
  owner = ANN;
  ownerAfterProbe = null;
  session = 'in';
  revision = 1;
  answer = refuse;
  onProbe = () => {};
  copiesGivenUp = 0;
  for (const person of [ANN, BOB]) await deleteUnsentWords(person);
  await sendWaitingWords();
  await recordings.sendRecordings();
  for (const { id } of await outboxOfPage.deviceOutbox.list(ANN)) {
    await outboxOfPage.deviceOutbox.finishRemoval(id);
    await outboxOfPage.deviceOutbox.finishDeletion(id);
  }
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

  test.each([
    ['a person of the list', 'mira', { name: 'Mira', tone: 'rose' }],
    ['nobody', null, undefined],
  ] as const)('a word of %s brings the name along', async (_who, sid, sent) => {
    const speaker = sid
      ? { name: 'Mira', tone: 'rose', rel: 'my daughter', birthday: null }
      : null;
    await keepNewWord(
      { ...createDraft(), sid, speaker } as WordDraft,
      await identifyAuthor(),
    );
    await sendWaitingWords();

    expect(requests[0]?.speaker).toEqual(sent);
  });

  test('a form that Ann opened keeps nothing for Bob', async () => {
    const author = await identifyAuthor();
    owner = BOB;

    expect(
      await readRejection(keepNewWord(createDraft(), author)),
    ).toMatchObject({
      message: 'another person signed in',
    });

    expect(await hasUnsentWords()).toBe(false);
    expect(requests).toEqual([]);
  });

  test('an unknown author is not replaced by a person who signed in later', async () => {
    owner = null;
    const author = await identifyAuthor();
    owner = BOB;
    revision += 1;

    expect(
      await readRejection(keepNewWord(createDraft(), author)),
    ).toMatchObject({
      message: 'another person signed in',
    });

    expect(requests).toEqual([]);
  });

  test('an author who stays unknown gets the direct way', async () => {
    owner = null;
    answer = accept;

    await keepNewWord(createDraft(), await identifyAuthor());

    expect(await hasUnsentWords()).toBe(false);
    expect(requests).toEqual([
      {
        url: '/api/entries',
        method: 'POST',
        owner: undefined,
        speaker: undefined,
      },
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
    spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(await sendBeforeSignOut()).toBeNull();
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
    spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new Error('broken');
    });

    const outcome = await requestDeletion(draft.id);

    expect(outcome).toBe('failed');
    expect(requests).toEqual([]);
  });
});

describe('a word with a recording', () => {
  const FILE = new File(['voice'], 'clip.m4a', { type: 'audio/mp4' });
  const RECORDING = { mediaId: 'media-a', file: FILE };

  const failFileWrites = (times: number) => {
    const { put } = IDBObjectStore.prototype;
    let left = times;
    spyOn(IDBObjectStore.prototype, 'put').mockImplementation(
      function putOrRefuse(this: IDBObjectStore, ...args) {
        if (this.name === 'files' && left > 0) {
          left -= 1;
          throw new DOMException('full', 'QuotaExceededError');
        }
        return put.apply(this, args);
      },
    );
  };

  test('is kept with what the card needs to play it', async () => {
    const place = await keepNewWord(
      createDraft(),
      await identifyAuthor(),
      RECORDING,
    );

    expect(place).toBe('device');
    expect(recordings.ownRecordings.value[0]).toMatchObject({
      state: 'waiting',
      recording: {
        mediaId: 'media-a',
        kind: 'audio',
        type: 'audio/mp4',
        sizeBytes: 5,
        durationSec: 1.5,
      },
    });
  });

  test('takes the place of the copies when the device is full', async () => {
    failFileWrites(1);

    const place = await keepNewWord(
      createDraft(),
      await identifyAuthor(),
      RECORDING,
    );

    expect(place).toBe('device');
    expect(copiesGivenUp).toBe(1);
  });

  test('is handed to the server when the device stays full, and the form sends the file', async () => {
    failFileWrites(2);
    answer = accept;

    const place = await keepNewWord(
      createDraft(),
      await identifyAuthor(),
      RECORDING,
    );

    expect(place).toBe('server');
    expect(await hasUnsentWords()).toBe(false);
  });

  test('a full device without a network is named as the reason', async () => {
    failFileWrites(2);

    const kept = keepNewWord(createDraft(), await identifyAuthor(), RECORDING);

    expect(await readRejection(kept)).toMatchObject({ reason: 'no-room' });
  });

  test('a read of the words does not wait for its upload', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    answer = async () => {
      if (requests.at(-1)?.url.endsWith('/media')) await held;
      return accept();
    };
    await keepNewWord(createDraft(), await identifyAuthor(), RECORDING);
    await sendWaitingWords();
    const uploading = recordings.sendRecordings();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(requests.at(-1)?.url).toEndWith('/media');
    await waitForSending();
    const second = createDraft();
    await keepNewWord(second, await identifyAuthor());
    await waitForSending();

    const urls = requests.map(({ url }) => url);
    expect(urls.filter((url) => url === '/api/entries')).toHaveLength(2);
    release();
    await uploading;
  });

  test('an earlier try is deleted also when its creation arrives late', async () => {
    const triedAt = Date.now();
    answer = async () => {
      throw Object.assign(new Error('not found'), {
        status: 404,
        data: { data: { code: 'ENTRY_NOT_FOUND' } },
      });
    };

    await words.deleteEarlierTry('old-id', await identifyAuthor(), triedAt);
    await sendWaitingWords();

    expect(words.discardedIds.value).toEqual(['old-id']);
    expect(await hasUnsentWords()).toBe(false);
    const deletions = requests.filter(({ method }) => method === 'DELETE');
    expect(new Set(deletions.map(({ url }) => url))).toEqual(
      new Set(['/api/entries/old-id']),
    );
  });

  test('a device that is broken is not called full', async () => {
    spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new Error('broken');
    });

    const kept = keepNewWord(createDraft(), await identifyAuthor(), RECORDING);

    expect(await readRejection(kept)).toMatchObject({ reason: 'blocked' });
  });

  test('a recording over the total is called too large for the device', async () => {
    const file = Object.defineProperty(new File(['x'], 'large.mp4'), 'size', {
      value: 501 * 1024 * 1024,
    });

    const kept = keepNewWord(createDraft(), await identifyAuthor(), {
      mediaId: 'media-a',
      file,
    });

    expect(await readRejection(kept)).toMatchObject({ reason: 'no-room' });
  });

  test('a sign-out waits for its recording and then asks nothing', async () => {
    await keepNewWord(createDraft(), await identifyAuthor(), RECORDING);
    await sendWaitingWords();
    await recordings.sendRecordings();
    answer = async () => {
      if (!requests.at(-1)?.url.endsWith('/media')) return accept();
      return { media: { mediaId: 'media-a' }, upload: null };
    };

    expect(await sendBeforeSignOut()).toBeNull();
  });

  test('an answer of the server is reported as it is', async () => {
    failFileWrites(2);
    answer = async () => {
      throw Object.assign(new Error('unavailable'), { status: 503 });
    };

    const kept = keepNewWord(createDraft(), await identifyAuthor(), RECORDING);

    expect(await readRejection(kept)).toMatchObject({ status: 503 });
  });

  test.each([
    ['is gone is forgotten', { status: 404 }, 0],
    ['cannot be read stays', { status: 500 }, 1],
  ] as const)(
    'a removed recording whose word %s',
    async (_, wordFailure, left) => {
      const { deviceOutbox } = outboxOfPage;
      const draft = createDraft();
      await keepNewWord(draft, await identifyAuthor(), RECORDING);
      await sendWaitingWords();
      await recordings.sendRecordings();
      await deviceOutbox.settleCreation(draft.id);
      await deviceOutbox.noteKey(draft.id, 'key');
      answer = async () => {
        throw Object.assign(new Error('not found'), {
          status: 404,
          data: { data: { code: 'MEDIA_NOT_FOUND' } },
        });
      };
      Object.assign(globalThis, {
        fetchWord: async () => {
          throw Object.assign(new Error('no word'), wordFailure);
        },
      });

      recordings.tryRecordingsNow();
      await recordings.sendRecordings();

      expect(await deviceOutbox.list(ANN)).toHaveLength(left);
    },
  );
});
