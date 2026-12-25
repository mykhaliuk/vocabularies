import { atMost, createDeviceDatabase } from './device-database';
import type { DBSchema, IDBPObjectStore } from 'idb';
import type { EntrySpeakerView, MediaKind } from '~/server/utils/entry-view';

const LIMIT_MS = 2000;
const BYTES_PER_EXTRA_SECOND = 10 * 1024 * 1024;
const UNSENT_FILES_LIMIT_BYTES = 500 * 1024 * 1024;

export interface WordDraft {
  id: string;
  word: string;
  gloss: string | null;
  story: string | null;
  sid: string | null;
  speaker: EntrySpeakerView | null;
  saidAt: string;
}

export interface Recording {
  mediaId: string;
  kind: MediaKind;
  type: string;
  sizeBytes: number;
  durationSec: number | null;
  key: string | null;
  lastAttachAt: number | null;
  reason: string | null;
}

interface KeptDraft extends WordDraft {
  owner: string;
  keptAt: string;
  lastCreationAt: number | null;
}

export interface UnsentWord extends KeptDraft {
  state: 'waiting' | 'refused';
  recording: Recording | null;
}

export interface SentWord extends KeptDraft {
  state: 'recording-waiting' | 'recording-refused' | 'recording-sent';
  recording: Recording;
}

export interface DiscardedWord {
  state: 'discarded';
  id: string;
  owner: string;
  lastCreationAt: number | null;
}

export interface RemovedRecording {
  state: 'recording-removed';
  id: string;
  owner: string;
  mediaId: string;
  lastAttachAt: number | null;
}

export type OutboxItem =
  | UnsentWord
  | SentWord
  | DiscardedWord
  | RemovedRecording;

export type WordWithRecording = (UnsentWord | SentWord) & {
  recording: Recording;
};

export const isUnsent = (item: OutboxItem): item is UnsentWord =>
  item.state === 'waiting' || item.state === 'refused';

const hasUnsentRecording = (item: OutboxItem): item is SentWord =>
  item.state === 'recording-waiting' || item.state === 'recording-refused';

export const isNotOnServer = (item: OutboxItem) =>
  isUnsent(item) || hasUnsentRecording(item);

const isSentWord = (item: OutboxItem): item is SentWord =>
  item.state === 'recording-sent' || hasUnsentRecording(item);

export const hasRecording = (item: OutboxItem): item is WordWithRecording =>
  'recording' in item && item.recording !== null;

export class NoRoomError extends Error {
  constructor() {
    super('the recordings that wait take all the space they may take');
  }
}

interface Schema extends DBSchema {
  items: { key: string; value: OutboxItem };
  files: { key: string; value: { id: string; file: Blob } };
}

type StoreName = 'items' | 'files';
type Store<Name extends StoreName> = IDBPObjectStore<
  Schema,
  StoreName[],
  Name,
  'readwrite'
>;

interface Stores {
  items: Store<'items'>;
  files: Store<'files'>;
}

const withRecordingField = (item: OutboxItem): OutboxItem =>
  isUnsent(item) ? { ...item, recording: item.recording ?? null } : item;

const readItem = async ({ items }: Stores, id: string) => {
  const item = await items.get(id);
  return item && withRecordingField(item);
};

const removeWithFile = async ({ items, files }: Stores, id: string) => {
  await items.delete(id);
  await files.delete(id);
};

const markRemoved = async (
  { items, files }: Stores,
  { id, owner, recording }: SentWord,
) => {
  const { mediaId, lastAttachAt } = recording;
  await items.put({
    state: 'recording-removed',
    id,
    owner,
    mediaId,
    lastAttachAt,
  });
  await files.delete(id);
};

const requireRoom = async (
  { items }: Stores,
  { id, sizeBytes }: { id: string; sizeBytes: number },
) => {
  let totalBytes = sizeBytes;
  for (const item of await items.getAll()) {
    if (item.id !== id && isNotOnServer(item) && hasRecording(item)) {
      totalBytes += item.recording.sizeBytes;
    }
  }
  if (totalBytes > UNSENT_FILES_LIMIT_BYTES) throw new NoRoomError();
};

export const createOutboxStore = ({ limitMs = LIMIT_MS } = {}) => {
  const database = createDeviceDatabase<Schema>({
    name: 'vocabu-outbox',
    version: 2,
    stores: ['items', 'files'],
    upgrade: (opened, oldVersion) => {
      if (oldVersion < 1) opened.createObjectStore('items', { keyPath: 'id' });
      opened.createObjectStore('files', { keyPath: 'id' });
    },
  });

  const run = <T>(
    mode: 'readonly' | 'readwrite',
    work: (stores: Stores) => Promise<T>,
  ) =>
    database.runTransaction(
      mode,
      (transaction) =>
        work({
          items: transaction.objectStore('items') as Store<'items'>,
          files: transaction.objectStore('files') as Store<'files'>,
        }),
      mode === 'readwrite' ? 'strict' : 'default',
    );

  const read = <T>(work: (stores: Stores) => Promise<T>) =>
    atMost(run('readonly', work), limitMs);
  const change = <T>(work: (stores: Stores) => Promise<T>) =>
    atMost(run('readwrite', work), limitMs);

  const removeLateWrite = ({ id, keptAt }: UnsentWord) =>
    run('readwrite', async (stores) => {
      const kept = await stores.items.get(id);
      if (kept && isUnsent(kept) && kept.keptAt === keptAt) {
        await removeWithFile(stores, id);
      }
    });

  const add = async (item: UnsentWord, file: Blob | null = null) => {
    const sizeBytes = file?.size ?? 0;
    const writing = run('readwrite', async (stores) => {
      if (file) {
        await requireRoom(stores, { id: item.id, sizeBytes });
        await stores.files.put({ id: item.id, file });
      }
      await stores.items.put(item);
    });
    const extraMs = (sizeBytes / BYTES_PER_EXTRA_SECOND) * 1000;
    try {
      await atMost(writing, limitMs + extraMs);
    } catch (error) {
      writing.then(() => removeLateWrite(item)).catch(() => {});
      throw error;
    }
  };

  const list = (owner: string): Promise<OutboxItem[]> =>
    read(async ({ items }) => {
      const all = await items.getAll();
      return all
        .filter((item) => item.owner === owner)
        .map((item) => withRecordingField(item));
    });

  const hasUnsent = () =>
    read(async ({ items }) => (await items.getAll()).some(isNotOnServer));

  const readFile = (id: string): Promise<Blob | null> =>
    read(async ({ files }) => (await files.get(id))?.file ?? null);

  const startCreation = (id: string, now: number) =>
    change(async (stores) => {
      const item = await readItem(stores, id);
      if (item?.state !== 'waiting') return null;
      const started = { ...item, lastCreationAt: now };
      await stores.items.put(started);
      return started;
    });

  const settleCreation = (id: string) =>
    change(async (stores) => {
      const item = await readItem(stores, id);
      if (item?.state === 'discarded') return 'discarded' as const;
      if (item && isUnsent(item)) {
        const { recording } = item;
        if (recording === null) await stores.items.delete(id);
        else {
          await stores.items.put({
            ...item,
            state: 'recording-waiting',
            recording,
          });
        }
      }
      return 'settled' as const;
    });

  const refuse = (id: string) =>
    change(async (stores) => {
      const item = await readItem(stores, id);
      if (item?.state !== 'waiting') return;
      await stores.items.put({ ...item, state: 'refused' });
    });

  const retry = (id: string) =>
    change(async (stores) => {
      const item = await readItem(stores, id);
      if (item?.state === 'refused') {
        await stores.items.put({ ...item, state: 'waiting' });
      } else if (item?.state === 'recording-refused') {
        await stores.items.put({
          ...item,
          state: 'recording-waiting',
          recording: { ...item.recording, reason: null },
        });
      }
    });

  const discard = (id: string) =>
    change(async (stores) => {
      const item = await stores.items.get(id);
      if (!item) return false;
      const { owner } = item;
      const lastCreationAt =
        'lastCreationAt' in item ? item.lastCreationAt : null;
      await stores.items.put({ state: 'discarded', id, owner, lastCreationAt });
      await stores.files.delete(id);
      return true;
    });

  const noteDeletion = (word: Omit<DiscardedWord, 'state'>) =>
    change(async (stores) => {
      await stores.items.put({ ...word, state: 'discarded' });
      await stores.files.delete(word.id);
    });

  const finishDeletion = (id: string) =>
    change(async (stores) => {
      const item = await stores.items.get(id);
      if (item?.state === 'discarded') await stores.items.delete(id);
    });

  const changeWaitingRecording = (
    id: string,
    work: (item: SentWord) => SentWord,
  ): Promise<SentWord | null> =>
    change(async ({ items }) => {
      const item = await items.get(id);
      if (item?.state !== 'recording-waiting') return null;
      const changed = work(item);
      await items.put(changed);
      return changed;
    });

  const readWaitingRecording = (id: string): Promise<SentWord | null> =>
    read(async ({ items }) => {
      const item = await items.get(id);
      return item?.state === 'recording-waiting' ? item : null;
    });

  const startAttach = (id: string, now: number) =>
    changeWaitingRecording(id, (item) => ({
      ...item,
      recording: { ...item.recording, lastAttachAt: now },
    }));

  const noteKey = (id: string, key: string) =>
    changeWaitingRecording(id, (item) => ({
      ...item,
      recording: { ...item.recording, key },
    }));

  const refuseRecording = (id: string, reason: string) =>
    changeWaitingRecording(id, (item) => ({
      ...item,
      state: 'recording-refused',
      recording: { ...item.recording, reason },
    }));

  const settleRecording = (id: string) =>
    changeWaitingRecording(id, (item) => ({
      ...item,
      state: 'recording-sent',
    }));

  const removeRecording = (id: string) =>
    change(async (stores) => {
      const item = await readItem(stores, id);
      if (!item || !hasRecording(item)) return false;
      if (isSentWord(item)) await markRemoved(stores, item);
      else {
        await stores.items.put({ ...item, recording: null });
        await stores.files.delete(id);
      }
      return true;
    });

  const finishRemoval = (id: string) =>
    change(async ({ items }) => {
      const item = await items.get(id);
      if (item?.state === 'recording-removed') await items.delete(id);
    });

  const forgetRecording = (id: string) =>
    change(async (stores) => {
      const item = await stores.items.get(id);
      if (item && isSentWord(item)) {
        await removeWithFile(stores, id);
      }
    });

  const removeSent = () =>
    change(async (stores) => {
      for (const { id, state } of await stores.items.getAll()) {
        if (state === 'recording-sent') await removeWithFile(stores, id);
      }
    });

  const removeUnsent = (owner: string) =>
    change(async (stores) => {
      for (const item of await stores.items.getAll()) {
        if (item.owner !== owner) continue;
        if (isUnsent(item)) await removeWithFile(stores, item.id);
        else if (hasUnsentRecording(item)) await markRemoved(stores, item);
      }
    });

  return {
    add,
    list,
    hasUnsent,
    readFile,
    startCreation,
    settleCreation,
    refuse,
    retry,
    discard,
    noteDeletion,
    finishDeletion,
    removeUnsent,
    readWaitingRecording,
    startAttach,
    noteKey,
    refuseRecording,
    settleRecording,
    removeRecording,
    finishRemoval,
    forgetRecording,
    removeSent,
  };
};

export type OutboxStore = ReturnType<typeof createOutboxStore>;
