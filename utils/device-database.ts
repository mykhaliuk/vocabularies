import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase, IDBPTransaction, StoreNames } from 'idb';

const LAST_CHANCE_MS = 300;

export type Mode = 'readonly' | 'readwrite';

export type DiskTransaction<Schema extends DBSchema> = IDBPTransaction<
  Schema,
  StoreNames<Schema>[],
  'readwrite'
>;

export class LimitError extends Error {
  constructor() {
    super('the store gave no answer in time');
  }
}

export const isQuotaError = (error: unknown) =>
  (error as { name?: string } | null)?.name === 'QuotaExceededError';

export const atMost = <T>(
  operation: Promise<T>,
  limitMs: number,
): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timer = setTimeout(() => reject(new LimitError()), LAST_CHANCE_MS);
    }, limitMs - LAST_CHANCE_MS);
  });
  return Promise.race([operation, limit]).finally(() => clearTimeout(timer));
};

interface DeviceDatabaseOptions<Schema extends DBSchema> {
  name: string;
  version: number;
  stores: StoreNames<Schema>[];
  upgrade: (database: IDBPDatabase<Schema>, oldVersion: number) => void;
}

export const createDeviceDatabase = <Schema extends DBSchema>({
  name,
  version,
  stores,
  upgrade,
}: DeviceDatabaseOptions<Schema>) => {
  let connection: Promise<IDBPDatabase<Schema>> | null = null;

  const disconnect = () => {
    connection = null;
  };

  const connect = () => {
    if (connection) return connection;
    connection = openDB<Schema>(name, version, {
      upgrade,
      blocking: (_current, _next, event) => {
        (event.target as IDBDatabase).close();
        disconnect();
      },
      terminated: disconnect,
    });
    connection.catch(disconnect);
    return connection;
  };

  const tryTransaction = async <T>(
    mode: Mode,
    work: (transaction: DiskTransaction<Schema>) => Promise<T>,
    durability: IDBTransactionDurability,
  ): Promise<T> => {
    const database = await connect();
    const transaction = database.transaction(stores, mode, { durability });
    const { done } = transaction;
    done.catch(() => {});
    try {
      const result = await work(transaction as DiskTransaction<Schema>);
      await done;
      return result;
    } catch (error) {
      const reason = transaction.error ?? error;
      try {
        transaction.abort();
      } catch {
        throw reason;
      }
      throw reason;
    }
  };

  const runTransaction = async <T>(
    mode: Mode,
    work: (transaction: DiskTransaction<Schema>) => Promise<T>,
    durability: IDBTransactionDurability = 'default',
  ): Promise<T> => {
    try {
      return await tryTransaction(mode, work, durability);
    } catch (error) {
      if (isQuotaError(error)) throw error;
      disconnect();
      return tryTransaction(mode, work, durability);
    }
  };

  return { runTransaction };
};
