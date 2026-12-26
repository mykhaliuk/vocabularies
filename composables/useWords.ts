// Keeps the words on the device true to the server (ADR-0024).
import type {
  EntryDetailResponse,
  EntrySpeakerView,
  FeedResponse,
} from '~/server/utils/entry-view';
import type { MeResponse } from '~/server/utils/auth';
import type {
  PeopleResponse,
  PersonView,
  SpeakerView,
} from '~/server/utils/speaker-view';
import type { KeptAccount, KeptPage, WordKey } from '~/utils/word-store';

const PAGE_LIMIT = 50;
const PAGE_TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 3;
const FULL_READ_AGE_MS = 5 * 60_000;

export type KnownSpeaker = EntrySpeakerView & { id: string };

type ReadKind = 'first' | 'all';
type ReadOutcome = 'kept' | 'erased' | 'failed';

// Rises when the kept words change.
export const wordsVersion = ref(0);
export const wordsReading = ref<'idle' | 'running' | 'failed'>('idle');
export const peopleVersion = ref(0);

const keptWords = createWordStore({
  isEraseOwed,
  onOutdatedDisk: () => {
    if (!isEraseOwed()) oweErase();
  },
  onFullDisk: () => void giveMomentsUpForWords(),
  onChange: () => {
    wordsVersion.value += 1;
  },
});

const canShowKeptData = () => readDeviceSession() === 'in';

// The worker of the previous version answers /api/ from its own cache. An
// address that is new each time has no old answer there.
const createFreshQuery = () => ({ fresh: crypto.randomUUID() });

// --- what the screens read ---

export const readKeptFeed = async (
  atLeast: number,
  through: WordKey | null,
): Promise<KeptPage | null> =>
  canShowKeptData() ? keptWords.readFeed(atLeast, through) : null;

export const readKeptWord = async (id: string) =>
  canShowKeptData() ? keptWords.readWord(id) : null;

export const readKeptEpochOnDevice = () => keptWords.readEpoch();
export const readNewestMoments = (limit: number) =>
  keptWords.readMoments(limit);

export const readKeptAccount = async (): Promise<KeptAccount | null> =>
  canShowKeptData() ? keptWords.readAccount() : null;

export const readKeptPeople = async (): Promise<PersonView[] | null> =>
  canShowKeptData() ? keptWords.readPeople() : null;

export const removeOutdatedPeople = () => keptWords.removeOutdatedPeople();

const readSpeakersOfWords = async (): Promise<KnownSpeaker[]> => {
  const kept = await readKeptFeed(Number.POSITIVE_INFINITY, null);
  const byId = new Map<string, KnownSpeaker>();
  for (const { sid, speaker } of kept?.words ?? []) {
    if (sid && speaker && !byId.has(sid))
      byId.set(sid, { id: sid, ...speaker });
  }
  return [...byId.values()];
};

export const readKeptSpeakers = async (): Promise<KnownSpeaker[]> =>
  (await readKeptPeople()) ?? (await readSpeakersOfWords());

export const fetchWord = async (
  id: string,
  options: { signal?: AbortSignal; retry?: number } = {},
): Promise<EntryDetailResponse> => {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    await waitForSending();
    const asked = await keptWords.readCopy();
    const answer = await $fetch<EntryDetailResponse>(
      `/api/entries/${encodeURIComponent(id)}`,
      { ...options, credentials: 'include', query: createFreshQuery() },
    );
    const word = { ...answer.entry, media: answer.media };
    const outcome = await keptWords.writeReadWord(word, asked);
    if (outcome !== 'stale') return answer;
  }
  throw new Error('the word changed during each attempt to read it');
};

// --- the read of all the words ---

interface PageAnswer {
  outcome: ReadOutcome;
  nextCursor: string | null;
}

const fetchPage = (cursor: string | null): Promise<FeedResponse> =>
  withTimeLimit(PAGE_TIMEOUT_MS, (signal) =>
    $fetch<FeedResponse>('/api/entries', {
      credentials: 'include',
      query: {
        ...createFreshQuery(),
        limit: PAGE_LIMIT,
        ...(cursor === null ? {} : { cursor }),
      },
      signal,
      retry: false,
    }),
  );

const readPage = async (
  cursor: string | null,
  isWholeRead: boolean,
): Promise<PageAnswer> => {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    await waitForSending();
    if (!canShowKeptData()) return { outcome: 'erased', nextCursor: null };
    const asked = await keptWords.readCopy();
    const page = await fetchPage(cursor);
    const outcome = await keptWords.writePage(page, {
      cursor,
      asked,
      isWholeRead,
    });
    if (outcome !== 'stale') return { outcome, nextCursor: page.nextCursor };
  }
  return { outcome: 'failed', nextCursor: null };
};

const closeWhenRefused = async () => {
  if (readDeviceSession() === 'out') await closePrivateScreen();
};

let isLeavingAfterForm = false;

const leaveAfterForm = () => {
  if (isLeavingAfterForm) return;
  isLeavingAfterForm = true;
  const stop = watch(useCompose().isOpen, (isOpen) => {
    if (isOpen) return;
    stop();
    isLeavingAfterForm = false;
    void closeWhenRefused();
  });
};

export const leaveAfterRefusal = async () => {
  if (useCompose().isOpen.value) leaveAfterForm();
  else await closeWhenRefused();
};

let lastFullReadAt = 0;

// Until then the kept words can be older than the words on the screen.
let hasFirstPage = false;
export const hasReadFirstWords = () => hasFirstPage;

const readPages = async (kind: ReadKind): Promise<ReadOutcome> => {
  const isWholeRead = kind === 'all';
  // A device that knows nothing about a session asks before it shows anything.
  if (readDeviceSession() === null) await probeSession();
  try {
    let cursor: string | null = null;
    do {
      const answer: PageAnswer = await readPage(cursor, isWholeRead);
      if (answer.outcome !== 'kept') {
        await leaveAfterRefusal();
        return answer.outcome;
      }
      hasFirstPage = true;
      cursor = answer.nextCursor;
    } while (isWholeRead && cursor !== null);
    if (isWholeRead) lastFullReadAt = Date.now();
    return 'kept';
  } catch (error) {
    console.error('[words] read failed', error);
    await leaveAfterRefusal();
    return 'failed';
  }
};

let running: Promise<void> | null = null;
let runningKind: ReadKind = 'first';
let isFullReadWanted = false;

const runReads = async (kind: ReadKind, canGrow: boolean) => {
  wordsReading.value = 'running';
  let restarts = 0;
  let outcome: ReadOutcome = 'kept';
  runningKind = kind;
  for (;;) {
    outcome = await readPages(runningKind);
    const canRestart =
      outcome === 'erased' && canShowKeptData() && restarts < MAX_ATTEMPTS;
    if (canRestart) restarts += 1;
    // A first page can show that words are missing after it.
    const isIncomplete =
      canGrow &&
      outcome === 'kept' &&
      runningKind === 'first' &&
      !(await keptWords.readCopy()).isComplete;
    const isNeeded = isFullReadWanted && outcome !== 'failed';
    isFullReadWanted = false;
    if (!canRestart && !isIncomplete && !isNeeded) break;
    runningKind = 'all';
  }
  wordsReading.value = outcome === 'kept' ? 'idle' : 'failed';
};

const startRead = (kind: ReadKind, canGrow = true): Promise<void> => {
  if (running) {
    if (kind === 'all' && runningKind === 'first') isFullReadWanted = true;
    return running;
  }
  running = runReads(kind, canGrow).finally(() => {
    running = null;
    const hasReadAll = runningKind === 'all' && wordsReading.value === 'idle';
    if (hasReadAll) void readPeopleAfterWords();
  });
  return running;
};

export const readFirstWords = () => startRead('first');
// The poll comes every few seconds: a failing later page must not come with it.
export const pollFirstWords = () => startRead('first', false);
export const readAllWords = () => startRead('all');

const readAllWordsOnceMore = () => {
  if (running) isFullReadWanted = true;
  else void readAllWords();
};

const fetchPeople = async (): Promise<PersonView[] | null> => {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    await waitForSending();
    if (!canShowKeptData()) return null;
    const asked = await keptWords.readCopy();
    const { speakers } = await withTimeLimit(PAGE_TIMEOUT_MS, (signal) =>
      $fetch<PeopleResponse>('/api/speakers', {
        credentials: 'include',
        query: createFreshQuery(),
        signal,
        retry: false,
      }),
    );
    const outcome = await keptWords.writePeople(speakers, asked);
    if (outcome === 'erased') return null;
    if (outcome === 'kept') {
      peopleVersion.value += 1;
      return speakers;
    }
  }
  return null;
};

const readPeopleAfterWords = async () => {
  try {
    await fetchPeople();
  } catch (error) {
    console.error('[people] read failed', error);
  }
};

export const readPeople = async (): Promise<PersonView[] | null> => {
  try {
    const people = await fetchPeople();
    if (people === null) await leaveAfterRefusal();
    else if (!(await keptWords.agreesWithWords(people))) readAllWordsOnceMore();
    return people;
  } catch (error) {
    console.error('[people] read failed', error);
    await leaveAfterRefusal();
    return null;
  }
};

// For a feed that cannot trust its kept words to have no hole.
export const readWordsAfter = async (last: WordKey) => {
  try {
    const { outcome, nextCursor } = await readPage(cursorOf(last), false);
    if (outcome !== 'kept') throw new Error(`the page was ${outcome}`);
    return { isEnd: nextCursor === null };
  } catch (error) {
    await leaveAfterRefusal();
    throw error;
  }
};

const readAllWordsWhenOld = () => {
  if (Date.now() - lastFullReadAt > FULL_READ_AGE_MS) void readAllWords();
};

// Both shells of the app call this. A hop between them unmounts one and mounts
// the other.
let shells = 0;

export const useWordSync = () => {
  const { isHydrating, payload } = useNuxtApp();
  const { data: renderedAccount } = useNuxtData<MeResponse>('me:entitlements');
  // No request leaves the browser for an account that came with the page.
  const accountFromServer =
    isHydrating && payload.serverRendered ? renderedAccount.value : null;

  const readWhenOnline = () => {
    void readAllWords();
    void copyMoments(true);
  };
  const readWhenVisible = () => {
    if (document.visibilityState !== 'visible') return;
    readAllWordsWhenOld();
    void copyMoments(true);
  };

  watch([wordsVersion, wordsReading], () => {
    if (wordsReading.value !== 'running') void copyMoments();
  });
  watch(wordsVersion, () => void forgetSettledRecordings());

  onMounted(async () => {
    shells += 1;
    startSending();
    window.addEventListener('online', readWhenOnline);
    document.addEventListener('visibilitychange', readWhenVisible);
    if (accountFromServer) {
      const { epoch } = await keptWords.readCopy();
      await keepAccount(accountFromServer, epoch);
    }
    readAllWordsWhenOld();
  });
  onUnmounted(() => {
    shells -= 1;
    window.removeEventListener('online', readWhenOnline);
    document.removeEventListener('visibilitychange', readWhenVisible);
  });
};

const REPLACEMENT_INTERVAL_MS = 4000;
const REPLACEMENT_MAX_ATTEMPTS = 75;

export const waitForNewMoment = async (
  entryId: string,
  newMediaId: string,
): Promise<boolean> => {
  const session = readSessionRevision();
  for (let attempt = 0; attempt < REPLACEMENT_MAX_ATTEMPTS; attempt++) {
    await new Promise((resolve) => {
      setTimeout(resolve, REPLACEMENT_INTERVAL_MS);
    });
    if (readSessionRevision() !== session) return false;
    try {
      const { media } = await withTimeLimit(PAGE_TIMEOUT_MS, (signal) =>
        fetchWord(entryId, { signal, retry: 0 }),
      );
      if (media?.mediaId === newMediaId) return true;
    } catch (error) {
      console.error('[words] check for the new moment failed', error);
    }
  }
  return false;
};

// --- what the person changes ---

export const readKeptEpoch = async () => (await keptWords.readCopy()).epoch;

export const keepWordChange = async <T>(
  send: () => Promise<T>,
  keep: (store: typeof keptWords, answer: T, epoch: string) => Promise<unknown>,
): Promise<T> => {
  const { epoch, peopleRevision } = await keptWords.readCopy();
  const answer = await send();
  await keep(keptWords, answer, epoch);
  const present = await keptWords.readCopy();
  const havePeopleChanged =
    present.epoch === epoch && present.peopleRevision !== peopleRevision;
  if (havePeopleChanged) readAllWordsOnceMore();
  return answer;
};

const keepPeopleChange = async (
  keep: (epoch: string) => Promise<unknown>,
  epoch: string,
) => {
  await keep(epoch);
  peopleVersion.value += 1;
};

export const keepNewPerson = (person: SpeakerView, epoch: string) =>
  keepPeopleChange((kept) => keptWords.addPerson(person, kept), epoch);

export const keepChangedPerson = (person: SpeakerView, epoch: string) =>
  keepPeopleChange((kept) => keptWords.changePerson(person, kept), epoch);

export const keepRemovedPerson = async (personId: string, epoch: string) => {
  await keepPeopleChange(
    (kept) => keptWords.removePerson(personId, kept),
    epoch,
  );
  readAllWordsOnceMore();
};

export const forgetWord = async (id: string) =>
  keptWords.removeWord(id, await readKeptEpoch());

// --- whose words they are ---

const readAgainAfterErase = () => {
  lastFullReadAt = 0;
  hasFirstPage = false;
  if (shells > 0 && canShowKeptData()) void readAllWords();
};

export const keepAccount = async (account: KeptAccount, epoch: string) => {
  if (!canShowKeptData()) return;
  const outcome = await keptWords.writeAccount(account, epoch);
  if (outcome === 'kept') void sendWaitingWords();
  if (outcome !== 'other') return;
  await purgePrivateData(oweErase());
  clearPrivateMemory();
  const { epoch: nextEpoch } = await keptWords.readCopy();
  if (!canShowKeptData()) return;
  await keptWords.writeAccount(account, nextEpoch);
  void sendWaitingWords();
};

export const forgetWordsInMemory = () => keptWords.forgetMemory();

// `note` comes from oweErase(), which must run before the session changes.
export const eraseKeptWords = async (note: string) => {
  // Also when the disk finishes late: the words that were read meanwhile are in
  // the memory only.
  await keptWords.eraseAll(() => {
    settleErase(note);
    readAgainAfterErase();
  });
  readAgainAfterErase();
};
