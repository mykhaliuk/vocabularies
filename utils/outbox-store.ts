import { atMost, createDeviceDatabase } from './device-database';
import type { DBSchema, IDBPObjectStore } from 'idb';
import type { EntrySpeakerView } from '~/server/utils/entry-view';

const LIMIT_MS = 2000;

export interface WordDraft {
  id: string;
  word: string;
  gloss: string | null;
  story: string | null;
  sid: string | null;
  speaker: EntrySpeakerView | null;
  saidAt: string;
}

export interface UnsentWord extends WordDraft {
  state: 'waiting' | 'refused';
  owner: string;
  keptAt: string;
  lastCreationAt: number | null;
}

export interface DiscardedWord {
  state: 'discarded';
  id: string;
  owner: string;
  lastCreationAt: number | null;
}

export type OutboxItem = UnsentWord | DiscardedWord;

export const isUnsent = (item: OutboxItem): item is UnsentWord =>
  item.state !== 'discarded';

interface Schema extends DBSchema {
  items: { key: string; value: OutboxItem };
}

type Items = IDBPObjectStore<Schema, ['items'], 'items', 'readwrite'>;

export const createOutboxStore = ({ limitMs = LIMIT_MS } = {}) => {
  const database = createDeviceDatabase<Schema>({
    name: 'vocabu-outbox',
    version: 1,
    stores: ['items'],
    upgrade: (created) => {
      created.createObjectStore('items', { keyPath: 'id' });
    },
  });

  const run = <T>(
    mode: 'readonly' | 'readwrite',
    work: (items: Items) => Promise<T>,
  ) =>
    database.runTransaction(
      mode,
      (transaction) => work(transaction.objectStore('items') as Items),
      mode === 'readwrite' ? 'strict' : 'default',
    );

  const read = <T>(work: (items: Items) => Promise<T>) =>
    atMost(run('readonly', work), limitMs);
  const change = <T>(work: (items: Items) => Promise<T>) =>
    atMost(run('readwrite', work), limitMs);

  const removeLateWrite = ({ id, keptAt }: UnsentWord) =>
    run('readwrite', async (items) => {
      const kept = await items.get(id);
      if (kept && isUnsent(kept) && kept.keptAt === keptAt) {
        await items.delete(id);
      }
    });

  const add = async (item: UnsentWord) => {
    const writing = run('readwrite', (items) => items.put(item));
    try {
      await atMost(writing, limitMs);
    } catch (error) {
      writing.then(() => removeLateWrite(item)).catch(() => {});
      throw error;
    }
  };

  const list = (owner: string): Promise<OutboxItem[]> =>
    read(async (items) => {
      const all = await items.getAll();
      return all.filter((item) => item.owner === owner);
    });

  const hasUnsent = () =>
    read(async (items) => (await items.getAll()).some(isUnsent));

  const startCreation = (id: string, now: number) =>
    change(async (items) => {
      const item = await items.get(id);
      if (item?.state !== 'waiting') return null;
      const started = { ...item, lastCreationAt: now };
      await items.put(started);
      return started;
    });

  const settleCreation = (id: string) =>
    change(async (items) => {
      const item = await items.get(id);
      if (item?.state === 'discarded') return 'discarded' as const;
      await items.delete(id);
      return 'settled' as const;
    });

  const setUnsentState = (id: string, state: UnsentWord['state']) =>
    change(async (items) => {
      const item = await items.get(id);
      if (item && isUnsent(item)) await items.put({ ...item, state });
    });

  const refuse = (id: string) => setUnsentState(id, 'refused');
  const retry = (id: string) => setUnsentState(id, 'waiting');

  const discard = (id: string) =>
    change(async (items) => {
      const item = await items.get(id);
      if (!item) return false;
      const { owner, lastCreationAt } = item;
      await items.put({ state: 'discarded', id, owner, lastCreationAt });
      return true;
    });

  const finishDeletion = (id: string) =>
    change(async (items) => {
      const item = await items.get(id);
      if (item?.state === 'discarded') await items.delete(id);
    });

  const removeUnsent = (owner: string) =>
    change(async (items) => {
      for (const item of await items.getAll()) {
        if (item.owner === owner && isUnsent(item)) await items.delete(item.id);
      }
    });

  return {
    add,
    list,
    hasUnsent,
    startCreation,
    settleCreation,
    refuse,
    retry,
    discard,
    finishDeletion,
    removeUnsent,
  };
};

export type OutboxStore = ReturnType<typeof createOutboxStore>;
