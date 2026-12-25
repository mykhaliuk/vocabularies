import { OWNER_MISMATCH } from '../shared/entry-owner';
import { isUnsent } from './outbox-store';
import type {
  DiscardedWord,
  OutboxItem,
  OutboxStore,
  UnsentWord,
} from './outbox-store';

const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const FIRST_SERVER_ERROR = 500;
const STOPPING_STATUSES = [401, 408, 429];
const LATE_REQUEST_MS = 60_000;

export class ForeignAnswerError extends Error {
  constructor() {
    super('the answer does not come from the app');
  }
}

type SendFailure = 'stop' | 'later' | 'refused';

interface FetchFailure {
  status?: number;
  data?: { data?: { code?: string } };
}

export const readFailure = (error: unknown) => {
  const { status, data } = (error ?? {}) as FetchFailure;
  return { status, code: data?.data?.code };
};

export const classifyFailure = (error: unknown): SendFailure => {
  if (error instanceof ForeignAnswerError) return 'later';
  const { status, code } = readFailure(error);
  if (status === undefined || STOPPING_STATUSES.includes(status)) return 'stop';
  if (code === OWNER_MISMATCH) return 'stop';
  if (status >= FIRST_SERVER_ERROR) return 'later';
  if (status === BAD_REQUEST || code !== undefined) return 'refused';
  return 'later';
};

export const canStillArrive = (lastTryAt: number | null, now: number) =>
  lastTryAt !== null && lastTryAt <= now && now - lastTryAt < LATE_REQUEST_MS;

const ageKey = (item: OutboxItem) => (isUnsent(item) ? item.keptAt : '');

const oldestFirst = (a: OutboxItem, b: OutboxItem) =>
  ageKey(a).localeCompare(ageKey(b));

interface OutboxSenderOptions {
  outbox: OutboxStore;
  createWord: (item: UnsentWord) => Promise<unknown>;
  deleteWord: (id: string, owner: string) => Promise<unknown>;
  onDeleted: (id: string) => Promise<unknown>;
  now?: () => number;
}

export const createOutboxSender = ({
  outbox,
  createWord,
  deleteWord,
  onDeleted,
  now = Date.now,
}: OutboxSenderOptions) => {
  const sendDeletion = async ({
    id,
    owner,
    lastCreationAt,
  }: Omit<DiscardedWord, 'state'>): Promise<boolean> => {
    try {
      await deleteWord(id, owner);
    } catch (error) {
      const { status } = error as FetchFailure;
      const failure = classifyFailure(error);
      const isGone = status === NOT_FOUND && failure === 'refused';
      if (!isGone) return failure !== 'stop';
      if (canStillArrive(lastCreationAt, now())) return true;
    }
    await onDeleted(id);
    await outbox.finishDeletion(id);
    return true;
  };

  const sendCreation = async (id: string): Promise<boolean> => {
    const item = await outbox.startCreation(id, now());
    if (!item) return true;
    try {
      await createWord(item);
    } catch (error) {
      const failure = classifyFailure(error);
      if (failure === 'refused') await outbox.refuse(id);
      return failure !== 'stop';
    }
    const state = await outbox.settleCreation(id);
    return state === 'discarded' ? sendDeletion(item) : true;
  };

  const runRound = async (owner: string) => {
    const items = (await outbox.list(owner)).sort(oldestFirst);
    for (const item of items) {
      if (isUnsent(item) && !(await sendCreation(item.id))) return;
      if (item.state === 'discarded' && !(await sendDeletion(item))) return;
    }
  };

  return { runRound };
};
