import type {
  EntrySpeakerView,
  EntryView,
  FeedEntryView,
  MediaView,
} from '~/server/utils/entry-view';
import type { Recording, UnsentWord, WordDraft } from '~/utils/outbox-store';

const ROUND_WAIT_MS = 10_000;
const ROUND_INTERVAL_MS = 30_000;

interface CreationAnswer {
  entry: EntryView;
  media: MediaView | null;
}

export const waitingWords = shallowRef<UnsentWord[]>([]);
export const discardedIds = shallowRef<string[]>([]);

const handledHere = new Set<string>();

const isCreationAnswer = (answer: unknown): answer is CreationAnswer => {
  const entry = (answer as Partial<CreationAnswer> | null)?.entry;
  return typeof entry?.id === 'string' && typeof entry.createdAt === 'string';
};

const toWrittenSpeaker = (speaker: EntrySpeakerView | null) =>
  speaker?.tone ? { name: speaker.name, tone: speaker.tone } : undefined;

const requestCreation = async (
  { id, word, gloss, story, sid, speaker, saidAt }: WordDraft,
  owner: string | null,
): Promise<CreationAnswer> => {
  const headers = await createOwnerHeaders(owner);
  return keepWordChange(
    async () => {
      const answer = await withTimeLimit(SEND_LIMIT_MS, (signal) =>
        $fetch<unknown>('/api/entries', {
          method: 'POST',
          credentials: 'include',
          headers,
          signal,
          body: {
            id,
            word,
            gloss: gloss ?? undefined,
            story: story ?? undefined,
            sid: sid ?? undefined,
            speaker: sid ? toWrittenSpeaker(speaker) : undefined,
            saidAt,
          },
        }),
      );
      if (!isCreationAnswer(answer)) throw new ForeignAnswerError();
      return answer;
    },
    (store, { entry, media }, epoch) =>
      store.addWord({ ...entry, media }, epoch),
  );
};

const showInFeed = (word: FeedEntryView) => {
  const shown = useState<FeedEntryView[]>('feed-cache-entries', () => []);
  if (shown.value.some(({ id }) => id === word.id)) return;
  shown.value = [word, ...shown.value];
};

const createWord = async (item: UnsentWord) => {
  const { entry, media } = await requestCreation(item, item.owner);
  handledHere.add(item.id);
  hasSent = true;
  if (waitingWords.value.some(({ id }) => id === item.id)) {
    showInFeed({ ...entry, media });
  }
};

const deleteWord = async (id: string, owner: string | null) => {
  const headers = await createOwnerHeaders(owner);
  const answer = await withTimeLimit(SEND_LIMIT_MS, (signal) =>
    $fetch<unknown>(`/api/entries/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers,
      signal,
    }),
  );
  if (answer) throw new ForeignAnswerError();
};

export const hideEverywhere = async (id: string) => {
  handledHere.add(id);
  useEntryRemoval().notifyRemoved(id);
  await forgetWord(id);
};

const sender = createOutboxSender({
  outbox: deviceOutbox,
  createWord,
  deleteWord,
  onDeleted: hideEverywhere,
});

export const forgetWaitingWords = () => {
  waitingWords.value = [];
  discardedIds.value = [];
  showRecordings([]);
};

const refreshList = async (owner: string) => {
  const items = await deviceOutbox.list(owner);
  if (readDeviceSession() !== 'in' || (await readOwner()) !== owner) return;
  const unsent = items.filter(isUnsent);
  const ids = new Set(items.map(({ id }) => id));
  const hasVanished = waitingWords.value.some(
    ({ id }) => !ids.has(id) && !handledHere.has(id),
  );
  waitingWords.value = unsent.sort((a, b) => b.keptAt.localeCompare(a.keptAt));
  discardedIds.value = items
    .filter(({ state }) => state === 'discarded')
    .map(({ id }) => id);
  showRecordings(items);
  if (hasVanished) void readFirstWords();
};

export const refreshOutbox = async () => {
  const owner = await readOwner();
  if (owner !== null) await refreshList(owner);
};

let isOwnerMissing = false;

const findOwner = async () => {
  const known = await readOwner();
  if (known !== null || !(await deviceOutbox.hasUnsent())) return known;
  await probeSession();
  const found = await readOwner();
  isOwnerMissing = found === null;
  return found;
};

let isRetryDue = true;

const retryRefused = async (owner: string) => {
  if (!isRetryDue) return;
  isRetryDue = false;
  for (const item of await deviceOutbox.list(owner)) {
    const { state } = item;
    if (state === 'refused' || state === 'recording-refused') {
      await deviceOutbox.retry(item.id);
    }
  }
};

const sendForOwner = async () => {
  if (readDeviceSession() !== 'in') {
    forgetWaitingWords();
    return;
  }
  const owner = await findOwner();
  if (owner === null) return;
  await retryRefused(owner);
  await refreshList(owner);
  await sender.runRound(owner);
  await refreshList(owner);
};

const runRound = async () => {
  isOwnerMissing = false;
  await sendForOwner();
  await leaveAfterRefusal();
};

let hasSent = false;
let round: Promise<void> | null = null;
let isRoundWanted = false;

const runRounds = async () => {
  do {
    isRoundWanted = false;
    try {
      await runRound();
    } catch (error) {
      console.error('[outbox] the round failed', error);
    }
  } while (isRoundWanted);
};

export const noteSent = () => {
  hasSent = true;
};

export const readAgainAfterFailure = () => {
  const isNeeded = hasSent && wordsReading.value === 'failed';
  hasSent = false;
  if (isNeeded && readDeviceSession() === 'in') void readAllWords();
};

export const sendWaitingWords = (): Promise<void> => {
  if (round) {
    isRoundWanted = true;
    return round;
  }
  round = runRounds().finally(() => {
    round = null;
    readAgainAfterFailure();
    void sendRecordings();
  });
  return round;
};

export const waitForSending = async () => {
  if (round) await waitAtMost(round, ROUND_WAIT_MS);
};

let isStarted = false;

export const startSending = () => {
  if (isStarted) return;
  isStarted = true;
  const isVisible = () => document.visibilityState === 'visible';
  const hasWork = () =>
    isOwnerMissing ||
    discardedIds.value.length > 0 ||
    hasRecordingWork() ||
    waitingWords.value.some(({ state }) => state === 'waiting');
  const sendNow = () => {
    tryRecordingsNow();
    void sendWaitingWords();
  };
  window.addEventListener('online', sendNow);
  document.addEventListener('visibilitychange', () => {
    if (isVisible()) sendNow();
  });
  setInterval(() => {
    if (isVisible() && hasWork()) void sendWaitingWords();
  }, ROUND_INTERVAL_MS);
  void sendWaitingWords();
};

export interface Author {
  owner: string | null;
  revision: number;
}

export const identifyAuthor = async (): Promise<Author> => {
  const known = await readOwner();
  if (known !== null) return { owner: known, revision: readSessionRevision() };
  await probeSession();
  return { owner: await readOwner(), revision: readSessionRevision() };
};

const confirmAuthor = async (author: Author): Promise<string | null> => {
  const present = await readOwner();
  const isOther =
    author.owner === null
      ? author.revision !== readSessionRevision()
      : present !== null && present !== author.owner;
  if (isOther) throw new Error('another person signed in');
  if (author.owner !== null) return author.owner;
  return present ?? (await identifyAuthor()).owner;
};

export interface NewRecording {
  mediaId: string;
  file: File;
  durationSec?: number;
}

type KeepRefusal = 'no-room' | 'blocked';

export class NotKeptError extends Error {
  reason: KeepRefusal;

  constructor(reason: KeepRefusal) {
    super(`the device did not keep the recording: ${reason}`);
    this.name = 'NotKeptError';
    this.reason = reason;
  }
}

const describeRecording = async ({
  mediaId,
  file,
  durationSec,
}: NewRecording): Promise<Recording> => ({
  mediaId,
  kind: file.type.startsWith('video/') ? 'video' : 'audio',
  type: file.type,
  sizeBytes: file.size,
  durationSec: durationSec ?? (await readMp4DurationSec(file)) ?? null,
  key: null,
  lastAttachAt: null,
  reason: null,
});

const addWithRoom = async (item: UnsentWord, file: File | null) => {
  try {
    await deviceOutbox.add(item, file);
  } catch (error) {
    if (!isQuotaError(error)) throw error;
    await giveMomentsUpForWords();
    await deviceOutbox.add(item, file);
  }
};

const keepOnDevice = async (
  draft: WordDraft,
  owner: string,
  added: NewRecording | null,
): Promise<KeepRefusal | null> => {
  try {
    const recording = added ? await describeRecording(added) : null;
    const item: UnsentWord = {
      ...draft,
      state: 'waiting',
      owner,
      keptAt: new Date().toISOString(),
      lastCreationAt: null,
      recording,
    };
    await addWithRoom(item, added?.file ?? null);
    return null;
  } catch (error) {
    console.error('[outbox] the device did not keep the word', error);
    const isFull = isQuotaError(error) || error instanceof NoRoomError;
    return isFull ? 'no-room' : 'blocked';
  }
};

const createDirectly = async (
  draft: WordDraft,
  owner: string | null,
  refusal: KeepRefusal | null,
) => {
  try {
    await requestCreation(draft, owner);
  } catch (error) {
    const hasAnswer = readFailure(error).status !== undefined;
    if (hasAnswer || refusal === null) throw error;
    throw new NotKeptError(refusal);
  }
};

type KeptPlace = 'device' | 'server';

export const keepNewWord = async (
  draft: WordDraft,
  author: Author,
  added: NewRecording | null = null,
): Promise<KeptPlace> => {
  const owner = await confirmAuthor(author);
  const refusal =
    owner === null ? 'blocked' : await keepOnDevice(draft, owner, added);
  if (owner === null || refusal !== null) {
    await createDirectly(draft, owner, added ? refusal : null);
    return 'server';
  }
  void navigator.storage?.persist?.();
  try {
    await refreshList(owner);
  } catch (error) {
    console.error('[outbox] the kept word cannot be shown yet', error);
  }
  void sendWaitingWords();
  return 'device';
};

export const deleteEarlierTry = async (
  id: string,
  { owner }: Author,
  triedAt: number,
) => {
  if (owner !== null) {
    try {
      await deviceOutbox.noteDeletion({ id, owner, lastCreationAt: triedAt });
      await hideEverywhere(id);
      await refreshList(owner);
      void sendWaitingWords();
      return;
    } catch (error) {
      console.error('[outbox] the deletion was not noted', error);
    }
  }
  await requestDeletion(id);
};

const discardWaitingWord = async (id: string): Promise<boolean> => {
  if (!(await deviceOutbox.discard(id))) return false;
  stopUpload(id);
  await hideEverywhere(id);
  waitingWords.value = waitingWords.value.filter((item) => item.id !== id);
  ownRecordings.value = ownRecordings.value.filter((item) => item.id !== id);
  void sendWaitingWords();
  return true;
};

const UNAUTHORIZED = 401;
const NOT_FOUND = 404;

export type DeleteOutcome = 'deleted' | 'signed-out' | 'failed';

export const requestDeletion = async (id: string): Promise<DeleteOutcome> => {
  try {
    if (await discardWaitingWord(id)) return 'deleted';
  } catch (error) {
    console.error('[outbox] the deletion was not noted', error);
    if (waitingWords.value.some((word) => word.id === id)) return 'failed';
  }
  try {
    await deleteWord(id, null);
  } catch (error) {
    const { status } = error as { status?: number };
    if (status === UNAUTHORIZED) return 'signed-out';
    if (status !== NOT_FOUND) {
      console.error('[words] delete failed', error);
      return 'failed';
    }
  }
  await hideEverywhere(id);
  return 'deleted';
};

export const retryWaitingWord = async (id: string) => {
  await deviceOutbox.retry(id);
  await sendWaitingWords();
};

export const hasUnsentWords = async () => {
  try {
    return await deviceOutbox.hasUnsent();
  } catch (error) {
    console.error('[outbox] the waiting words cannot be read', error);
    return false;
  }
};

const countUnsent = async (owner: string) =>
  (await deviceOutbox.list(owner)).filter(isNotOnServer).length;

export interface UnsentWords {
  owner: string;
  count: number;
}

export const sendBeforeSignOut = async (): Promise<UnsentWords | null> => {
  try {
    const owner = await readOwner();
    if (owner === null || (await countUnsent(owner)) === 0) return null;
    await waitAtMost(sendWaitingWords().then(sendRecordings), ROUND_WAIT_MS);
    const count = await countUnsent(owner);
    return count === 0 ? null : { owner, count };
  } catch (error) {
    console.error('[outbox] the waiting words cannot be counted', error);
    return null;
  }
};

export const deleteUnsentWords = async (owner: string): Promise<boolean> => {
  try {
    await deviceOutbox.removeUnsent(owner);
    stopAllUploads();
    return true;
  } catch (error) {
    console.error('[outbox] the waiting words were not removed', error);
    return false;
  }
};
