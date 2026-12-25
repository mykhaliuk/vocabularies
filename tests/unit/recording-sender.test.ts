import { beforeEach, describe, expect, test } from 'bun:test';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { createOutboxStore } from '~/utils/outbox-store';
import { createRecordingSender } from '~/utils/recording-sender';
import { UploadAbort, UploadError } from '~/utils/upload-file';
import type { OutboxStore, UnsentWord } from '~/utils/outbox-store';
import type { WordMedia } from '~/utils/recording-sender';

const OWNER = 'ann@example.com';
const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;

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
  recording: {
    mediaId: `media-${id}`,
    kind: 'audio',
    type: 'audio/mp4',
    sizeBytes: 5,
    durationSec: null,
    key: null,
    lastAttachAt: null,
    reason: null,
  },
});

const failure = (status?: number, code?: string) =>
  Object.assign(new Error('failed'), {
    status,
    data: code === undefined ? undefined : { data: { code } },
  });

let outbox: OutboxStore;
let sent: string[];
let clock: number;
let isSessionOver: boolean;
let uploadSignal: AbortSignal | null;
let mediaOnServer: WordMedia;
const failures = new Map<string, unknown[]>();
const hooks = new Map<string, () => Promise<unknown>>();
const confirmed = new Set<string>();

const note = async (step: string) => {
  sent.push(step);
  await hooks.get(step)?.();
  const error = failures.get(step)?.shift();
  if (error) throw error;
};

const failOnce = (step: string, ...errors: unknown[]) =>
  failures.set(step, errors);

const createSender = () =>
  createRecordingSender({
    outbox,
    attach: async ({ id }) => {
      await note(`attach ${id}`);
      const upload = { uploadUrl: `put ${id}`, key: `key-${id}` };
      return { upload: confirmed.has(id) ? null : upload };
    },
    upload: async ({ id }, uploadUrl, file, signal) => {
      uploadSignal = signal;
      expect(uploadUrl).toBe(`put ${id}`);
      expect(await file.text()).toBe('voice');
      await note(`put ${id}`);
      if (signal.aborted) throw new UploadAbort();
    },
    confirm: async ({ id }, key) => {
      expect(key).toBe(`key-${id}`);
      await note(`confirm ${id}`);
    },
    removeMedia: ({ id, mediaId }) => note(`remove ${id} ${mediaId}`),
    readMedia: async (id) => {
      await note(`read ${id}`);
      return mediaOnServer;
    },
    onAccepted: ({ id }) => note(`accepted ${id}`),
    onRemoved: ({ id }) => note(`removed ${id}`),
    onWordGone: (id) => note(`gone ${id}`),
    onChange: async () => {},
    canSettle: () => !isSessionOver,
    now: () => clock,
  });

type Sender = ReturnType<typeof createSender>;

const states = async () =>
  Object.fromEntries(
    (await outbox.list(OWNER)).map(({ id, state }) => [id, state]),
  );

const reasonOf = async (id: string) => {
  const item = (await outbox.list(OWNER)).find((one) => one.id === id);
  return item && 'recording' in item ? item.recording?.reason : undefined;
};

const addWaiting = async (id: string, minute: number) => {
  await outbox.add(createItem(id, minute), new Blob(['voice']));
  await outbox.settleCreation(id);
};

const WHOLE_WAY = ['attach old', 'put old', 'confirm old', 'accepted old'];
const NEXT_ONE = WHOLE_WAY.map((step) => step.replace('old', 'young'));

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  outbox = createOutboxStore();
  sent = [];
  clock = 10 * MINUTE_MS;
  isSessionOver = false;
  uploadSignal = null;
  mediaOnServer = { mediaId: null };
  failures.clear();
  hooks.clear();
  confirmed.clear();
  await addWaiting('young', 2);
  await addWaiting('old', 1);
});

describe('one recording after another', () => {
  test('goes attach, upload, confirm, the oldest word first', async () => {
    await createSender().runRound(OWNER);

    expect(sent).toEqual([...WHOLE_WAY, ...NEXT_ONE]);
    expect(await states()).toEqual({
      old: 'recording-sent',
      young: 'recording-sent',
    });
  });

  test('its key is on the device before the first byte leaves', async () => {
    let key: string | null | undefined;
    hooks.set('put old', async () => {
      key = (await outbox.readWaitingRecording('old'))?.recording.key;
    });

    await createSender().runRound(OWNER);

    expect(key).toBe('key-old');
  });

  test('a recording that the server had confirmed is not sent again', async () => {
    confirmed.add('old');

    await createSender().runRound(OWNER);

    expect(sent).toEqual(['attach old', 'accepted old', ...NEXT_ONE]);
    expect((await states()).old).toBe('recording-sent');
  });

  test('a session that ended during the confirm leaves it to its author', async () => {
    hooks.set('confirm old', async () => {
      isSessionOver = true;
    });

    await createSender().runRound(OWNER);

    expect((await states()).old).toBe('recording-waiting');
  });
});

describe('after an interruption', () => {
  beforeEach(async () => {
    await outbox.forgetRecording('young');
    await outbox.noteKey('old', 'key-old');
  });

  test('the confirm comes first, and a stored file is not sent again', async () => {
    await createSender().runRound(OWNER);

    expect(sent).toEqual(['confirm old', 'accepted old']);
  });

  test('a file that is not there is sent', async () => {
    failOnce('confirm old', failure(400));

    await createSender().runRound(OWNER);

    expect(sent).toEqual(['confirm old', ...WHOLE_WAY]);
  });

  test('a recording that was removed on another device does not come back', async () => {
    failOnce('confirm old', failure(404, 'MEDIA_NOT_FOUND'));

    await createSender().runRound(OWNER);

    expect(sent).toEqual(['confirm old', 'read old']);
    expect(await states()).toEqual({});
  });

  test('a recording whose place is taken stays with the person', async () => {
    failOnce('confirm old', failure(404, 'MEDIA_NOT_FOUND'));
    mediaOnServer = { mediaId: 'another' };

    await createSender().runRound(OWNER);

    expect(await states()).toEqual({ old: 'recording-refused' });
    expect(await reasonOf('old')).toBe('ENTRY_MOMENT_CONFLICT');
    expect(await outbox.readFile('old')).not.toBeNull();
  });

  test('a confirm that finds no recording and no word forgets both', async () => {
    failOnce('confirm old', failure(404, 'MEDIA_NOT_FOUND'));
    mediaOnServer = { isGone: true };

    await createSender().runRound(OWNER);

    expect(sent).toEqual(['confirm old', 'read old', 'gone old']);
    expect(await states()).toEqual({});
  });

  test('a word that cannot be read decides nothing', async () => {
    failOnce('confirm old', failure(404, 'MEDIA_NOT_FOUND'));
    failOnce('read old', failure());

    await createSender().runRound(OWNER);

    expect(await states()).toEqual({ old: 'recording-waiting' });
  });
});

describe('an attach that fails', () => {
  test('no answer ends the round and loses nothing', async () => {
    failOnce('attach old', failure());

    await createSender().runRound(OWNER);

    expect(sent).toEqual(['attach old']);
    expect(await states()).toEqual({
      old: 'recording-waiting',
      young: 'recording-waiting',
    });
  });

  test.each([
    ['a 5xx', failure(503), 'recording-waiting', null],
    ['a 400', failure(400), 'recording-refused', 'REFUSED'],
    [
      'a word that has a recording',
      failure(409, 'ENTRY_MOMENT_CONFLICT'),
      'recording-refused',
      'ENTRY_MOMENT_CONFLICT',
    ],
  ] as const)(
    '%s holds one recording and not the next one',
    async (_, error, state, reason) => {
      failOnce('attach old', error);

      await createSender().runRound(OWNER);

      expect(sent).toEqual(['attach old', ...NEXT_ONE]);
      expect((await states()).old).toBe(state);
      expect(await reasonOf('old')).toBe(reason);
    },
  );

  test('an attach that finds no word forgets the recording', async () => {
    failOnce('attach old', failure(404, 'ENTRY_NOT_FOUND'));

    await createSender().runRound(OWNER);

    expect(sent).toEqual(['attach old', 'gone old', ...NEXT_ONE]);
    expect(await states()).toEqual({ young: 'recording-sent' });
  });

  test('a file that is lost is reported before the server hears of it', async () => {
    await outbox.forgetRecording('old');
    const lost = createItem('old', 1);
    await outbox.add(lost);
    await outbox.settleCreation('old');

    await createSender().runRound(OWNER);

    expect(sent).toEqual(NEXT_ONE);
    expect(await reasonOf('old')).toBe('FILE_LOST');
  });
});

describe('an upload that fails', () => {
  test.each([
    ['a broken connection', new Error('upload network error')],
    ['a 5xx of the bucket', new UploadError(503, undefined)],
    ['an address that expired', new UploadError(403, 'ExpiredToken')],
    ['a slow connection', new UploadError(400, 'RequestTimeout')],
    ['too many requests', new UploadError(429, undefined)],
  ] as const)('%s lets the next one go first', async (_, error) => {
    failOnce('put old', error);

    await createSender().runRound(OWNER);

    expect(sent).toEqual(['attach old', 'put old', ...NEXT_ONE]);
    expect((await states()).old).toBe('recording-waiting');
  });

  test('a bucket that says "locked" has the file', async () => {
    failOnce('put old', new UploadError(409, 'ObjectLockedByBucketPolicy'));

    await createSender().runRound(OWNER);

    expect((await states()).old).toBe('recording-sent');
  });

  test('a bucket that refuses the file ends in a refusal', async () => {
    failOnce('put old', new UploadError(400, 'EntityTooLarge'));
    failOnce('confirm old', failure(400));

    await createSender().runRound(OWNER);

    expect((await states()).old).toBe('recording-refused');
    expect(await reasonOf('old')).toBe('STORAGE_REFUSED');
  });

  test('the pause grows up to ten minutes', async () => {
    const sender = createSender();
    failOnce('attach old', ...Array.from({ length: 8 }, () => failure(503)));
    await outbox.forgetRecording('young');
    const tries: number[] = [];
    let last = clock;
    hooks.set('attach old', async () => {
      tries.push((clock - last) / SECOND_MS);
      last = clock;
    });

    for (let second = 0; second < 45 * 60; second += 10) {
      await sender.runRound(OWNER);
      clock += 10 * SECOND_MS;
    }

    expect(tries).toEqual([0, 30, 60, 120, 240, 480, 600, 600]);
  });

  test('a signal of the page ends every pause', async () => {
    const sender = createSender();
    failOnce('attach old', failure(503));
    failOnce('attach young', failure(503));
    await sender.runRound(OWNER);
    await sender.runRound(OWNER);
    expect(await states()).toEqual({
      old: 'recording-waiting',
      young: 'recording-waiting',
    });

    sender.endPauses();
    await sender.runRound(OWNER);

    expect(await states()).toEqual({
      old: 'recording-sent',
      young: 'recording-sent',
    });
  });

  test('a try that the person asks for ends one pause', async () => {
    const sender = createSender();
    failOnce('attach old', failure(503));
    failOnce('attach young', failure(503));
    await sender.runRound(OWNER);

    sender.endPause('old');
    await sender.runRound(OWNER);

    expect(await states()).toEqual({
      old: 'recording-sent',
      young: 'recording-waiting',
    });
  });

  test('a file that is absent after its upload ends in a refusal', async () => {
    failOnce('confirm old', failure(400));

    await createSender().runRound(OWNER);

    expect(await reasonOf('old')).toBe('REFUSED');
  });

  test('an address that is refused again and again ends in a refusal', async () => {
    const sender = createSender();
    const refusal = new UploadError(403, 'AccessDenied');
    failOnce('put old', refusal, refusal);
    failOnce('confirm old', failure(400), failure(400));
    await sender.runRound(OWNER);
    clock += MINUTE_MS;

    await sender.runRound(OWNER);

    expect((await states()).old).toBe('recording-refused');
  });

  test('a signal that comes during a failing try ends its pause too', async () => {
    const sender = createSender();
    failOnce('put old', new Error('upload network error'));
    hooks.set('put old', async () => sender.endPauses());
    await sender.runRound(OWNER);

    await sender.runRound(OWNER);

    expect((await states()).old).toBe('recording-sent');
  });
});

describe('a deletion or a removal on the way', () => {
  const STEPS = ['attach old', 'put old', 'confirm old'];

  test.each(STEPS)('a deleted word stays deleted during %s', async (step) => {
    hooks.set(step, () => outbox.discard('old'));

    await createSender().runRound(OWNER);

    expect((await states()).old).toBe('discarded');
    const last = sent.filter((one) => one.endsWith('old')).at(-1);
    expect(last).toBe(step === 'confirm old' ? 'accepted old' : step);
  });

  test.each([
    ['this recording stops', (sender: Sender) => sender.abort('old'), true],
    [
      'another recording does not stop',
      (sender: Sender) => sender.abort('young'),
      false,
    ],
    ['everything stops', (sender: Sender) => sender.abortAll(), true],
  ] as const)('an abort of %s the bytes', async (_, abort, isStopped) => {
    const sender = createSender();
    let wasStopped = false;
    hooks.set('put old', async () => {
      abort(sender);
      wasStopped = uploadSignal?.aborted ?? false;
    });

    await sender.runRound(OWNER);

    expect(wasStopped).toBe(isStopped);
  });
});

describe('a removal', () => {
  beforeEach(() => outbox.forgetRecording('young'));

  test('does not wait for the pause of the upload that it stopped', async () => {
    const sender = createSender();
    hooks.set('put old', async () => {
      await outbox.removeRecording('old');
      sender.abort('old');
    });
    await sender.runRound(OWNER);

    await sender.runRound(OWNER);

    expect(sent.at(-1)).toBe('remove old media-old');
  });

  test('tells the server and then ends', async () => {
    await outbox.removeRecording('old');

    await createSender().runRound(OWNER);

    expect(sent).toEqual(['remove old media-old', 'removed old']);
    expect(await states()).toEqual({});
  });

  test('goes before the uploads', async () => {
    await addWaiting('young', 2);
    await addWaiting('older', 0);
    await outbox.removeRecording('old');

    await createSender().runRound(OWNER);

    expect(sent[0]).toBe('remove old media-old');
  });

  test('is repeated after a 5xx and holds nothing up', async () => {
    await outbox.removeRecording('old');
    await addWaiting('young', 2);
    failOnce('remove old media-old', failure(503));
    const sender = createSender();
    await sender.runRound(OWNER);
    expect(await states()).toEqual({
      old: 'recording-removed',
      young: 'recording-sent',
    });
    clock += MINUTE_MS;

    await sender.runRound(OWNER);

    expect(await states()).toEqual({ young: 'recording-sent' });
  });

  test('is repeated while an attach can still arrive', async () => {
    await outbox.startAttach('old', clock);
    await outbox.removeRecording('old');
    const sender = createSender();

    await sender.runRound(OWNER);
    expect(sent).toEqual(['remove old media-old']);
    clock += MINUTE_MS;
    await sender.runRound(OWNER);

    expect(sent.slice(1)).toEqual(['remove old media-old', 'removed old']);
    expect(await states()).toEqual({});
  });

  test('a word that is gone ends it, no network does not', async () => {
    await outbox.removeRecording('old');
    failOnce(
      'remove old media-old',
      failure(),
      failure(404, 'ENTRY_NOT_FOUND'),
    );
    const sender = createSender();

    await sender.runRound(OWNER);
    expect(await states()).toEqual({ old: 'recording-removed' });
    await sender.runRound(OWNER);

    expect(await states()).toEqual({});
  });
});
