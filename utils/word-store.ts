// The words of the person on their device (ADR-0024). The copy is disposable:
// the server is the source of truth, and an erase can come at any moment.
import {
  LimitError,
  atMost,
  createDeviceDatabase,
  isQuotaError,
} from './device-database';
import type { DBSchema } from 'idb';
import type { DiskTransaction, Mode } from './device-database';
import type { MeResponse, PublicUser } from '~/server/utils/auth';
import type {
  EntrySpeakerView,
  EntryView,
  FeedEntryView,
  FeedResponse,
} from '~/server/utils/entry-view';
import type { PersonView, SpeakerView } from '~/server/utils/speaker-view';

const DATABASE = 'vocabu';
const VERSION = 1;
const LIMIT_MS = 2000;

const COPY = 'copy';
const ACCOUNT = 'account';
const PEOPLE = 'people';

export interface Copy {
  // Another value after each erase.
  epoch: string;
  // Rises with each change that the server accepted.
  revision: number;
  isComplete: boolean;
  peopleRevision?: number;
}

interface KeptPeople {
  epoch: string;
  people: PersonView[];
}

export type WordKey = Pick<EntryView, 'createdAt' | 'id'>;

export type KeptAccount = PublicUser & Partial<MeResponse>;

export interface KeptPage {
  words: FeedEntryView[];
  hasMore: boolean;
  isComplete: boolean;
}

export type WriteOutcome = 'kept' | 'stale' | 'erased';

export interface PageWrite {
  cursor: string | null;
  asked: Copy;
  // One unbroken read that began at the first page.
  isWholeRead: boolean;
}

interface Schema extends DBSchema {
  entries: {
    key: string;
    value: FeedEntryView;
    indexes: { byAge: [string, string] };
  };
  meta: { key: string; value: Copy | KeptAccount | KeptPeople };
}

interface Transaction {
  readCopy: () => Promise<Copy | undefined>;
  writeCopy: (copy: Copy) => Promise<unknown>;
  readAccount: () => Promise<KeptAccount | undefined>;
  writeAccount: (account: KeptAccount) => Promise<unknown>;
  readPeople: () => Promise<KeptPeople | undefined>;
  writePeople: (kept: KeptPeople) => Promise<unknown>;
  removePeople: () => Promise<unknown>;
  readWord: (id: string) => Promise<FeedEntryView | undefined>;
  writeWord: (word: FeedEntryView) => Promise<unknown>;
  removeWord: (id: string) => Promise<unknown>;
  // Newest first, until `visit` answers false.
  walk: (visit: (word: FeedEntryView) => boolean) => Promise<void>;
  // After `newest`, down to `oldest` with it. Null: no limit on that side.
  removeWindow: (
    newest: WordKey | null,
    oldest: WordKey | null,
  ) => Promise<void>;
  clear: () => Promise<unknown>;
}

type Work<T> = (transaction: Transaction) => Promise<T>;

interface Place {
  runTransaction: <T>(mode: Mode, work: Work<T>) => Promise<T>;
}

export const isOlderThan = (word: WordKey, other: WordKey) =>
  word.createdAt < other.createdAt ||
  (word.createdAt === other.createdAt && word.id < other.id);

// The cursor of GET /api/entries: "<createdAt>_<id>".
export const cursorOf = ({ createdAt, id }: WordKey) => `${createdAt}_${id}`;

const keyOfCursor = (cursor: string): WordKey => {
  const end = cursor.indexOf('_');
  return { createdAt: cursor.slice(0, end), id: cursor.slice(end + 1) };
};

const createCopy = (): Copy => ({
  epoch: crypto.randomUUID(),
  revision: 0,
  isComplete: false,
});

const isInWindow = (
  word: WordKey,
  newest: WordKey | null,
  oldest: WordKey | null,
) =>
  (newest === null || isOlderThan(word, newest)) &&
  (oldest === null || !isOlderThan(word, oldest));

// --- the database ---

const indexKey = ({ createdAt, id }: WordKey): [string, string] => [
  createdAt,
  id,
];

const windowRange = (newest: WordKey | null, oldest: WordKey | null) => {
  if (newest && oldest) {
    return IDBKeyRange.bound(indexKey(oldest), indexKey(newest), false, true);
  }
  if (newest) return IDBKeyRange.upperBound(indexKey(newest), true);
  if (oldest) return IDBKeyRange.lowerBound(indexKey(oldest));
  return null;
};

// Only IndexedDB requests may be awaited in here: a transaction closes across
// any other await.
const onDisk = (transaction: DiskTransaction<Schema>): Transaction => {
  const entries = transaction.objectStore('entries');
  const meta = transaction.objectStore('meta');
  const byAge = entries.index('byAge');
  return {
    readCopy: () => meta.get(COPY) as Promise<Copy | undefined>,
    writeCopy: (copy) => meta.put(copy, COPY),
    readAccount: () => meta.get(ACCOUNT) as Promise<KeptAccount | undefined>,
    writeAccount: (account) => meta.put(account, ACCOUNT),
    readPeople: () => meta.get(PEOPLE) as Promise<KeptPeople | undefined>,
    writePeople: (kept) => meta.put(kept, PEOPLE),
    removePeople: () => meta.delete(PEOPLE),
    readWord: (id) => entries.get(id),
    writeWord: (word) => entries.put(word),
    removeWord: (id) => entries.delete(id),
    walk: async (visit) => {
      let cursor = await byAge.openCursor(null, 'prev');
      while (cursor && visit(cursor.value)) cursor = await cursor.continue();
    },
    removeWindow: async (newest, oldest) => {
      const ids = await byAge.getAllKeys(windowRange(newest, oldest));
      await Promise.all(ids.map((id) => entries.delete(id)));
    },
    clear: () =>
      Promise.all([entries.clear(), meta.delete(ACCOUNT), meta.delete(PEOPLE)]),
  };
};

const createDisk = (): Place => {
  const database = createDeviceDatabase<Schema>({
    name: DATABASE,
    version: VERSION,
    stores: ['entries', 'meta'],
    upgrade: (created) => {
      const entries = created.createObjectStore('entries', { keyPath: 'id' });
      entries.createIndex('byAge', ['createdAt', 'id']);
      created.createObjectStore('meta');
    },
  });
  return {
    runTransaction: (mode, work) =>
      database.runTransaction(mode, (transaction) => work(onDisk(transaction))),
  };
};

// --- the memory of the page ---

interface MemoryContent {
  copy: Copy;
  account: KeptAccount | undefined;
  people: KeptPeople | undefined;
  words: FeedEntryView[];
}

const createMemory = (content: MemoryContent): Place => {
  const words = new Map(content.words.map((word) => [word.id, word]));
  let { copy, account, people } = content;
  let queue: Promise<unknown> = Promise.resolve();

  const newestFirst = () =>
    [...words.values()].sort((a, b) => (isOlderThan(a, b) ? 1 : -1));

  const transaction: Transaction = {
    readCopy: async () => copy,
    writeCopy: async (next) => {
      copy = next;
    },
    readAccount: async () => account,
    writeAccount: async (next) => {
      account = next;
    },
    readPeople: async () => people,
    writePeople: async (next) => {
      people = next;
    },
    removePeople: async () => {
      people = undefined;
    },
    readWord: async (id) => words.get(id),
    writeWord: async (word) => words.set(word.id, word),
    removeWord: async (id) => words.delete(id),
    walk: async (visit) => {
      for (const word of newestFirst()) if (!visit(word)) return;
    },
    removeWindow: async (newest, oldest) => {
      for (const word of words.values()) {
        if (isInWindow(word, newest, oldest)) words.delete(word.id);
      }
    },
    clear: async () => {
      words.clear();
      account = undefined;
      people = undefined;
    },
  };

  const runTransaction = <T>(_mode: Mode, work: Work<T>): Promise<T> => {
    const result = queue.then(() => work(transaction));
    queue = result.catch(() => {});
    return result;
  };

  return { runTransaction };
};

const createEmptyMemory = () =>
  createMemory({
    copy: createCopy(),
    account: undefined,
    people: undefined,
    words: [],
  });

const readWords: Work<FeedEntryView[]> = async (transaction) => {
  const words: FeedEntryView[] = [];
  await transaction.walk((word) => {
    words.push(word);
    return true;
  });
  return words;
};

const readContent: Work<MemoryContent> = async (transaction) => {
  const words = await readWords(transaction);
  return {
    copy: (await transaction.readCopy()) ?? createCopy(),
    account: await transaction.readAccount(),
    people: await transaction.readPeople(),
    words,
  };
};

const eraseWork: Work<void> = async (transaction) => {
  await transaction.clear();
  await transaction.writeCopy(createCopy());
};

const readPeopleOfCopy: Work<PersonView[] | null> = async (transaction) => {
  const copy = await transaction.readCopy();
  const kept = await transaction.readPeople();
  return copy && kept?.epoch === copy.epoch ? kept.people : null;
};

const changeWordsOf = async (
  transaction: Transaction,
  personId: string,
  change: (word: FeedEntryView) => FeedEntryView,
) => {
  const words = await readWords(transaction);
  const changed = words.filter(({ sid }) => sid === personId).map(change);
  await Promise.all(changed.map(transaction.writeWord));
};

const putLastUsedFirst = async (
  transaction: Transaction,
  personId: string | null,
  epoch: string,
) => {
  const people = await readPeopleOfCopy(transaction);
  const used = people?.find(({ id }) => id === personId);
  if (!people || !used) return;
  await transaction.writePeople({
    epoch,
    people: [used, ...people.filter((person) => person !== used)],
  });
};

const toSpeakerOnWord = ({
  name,
  tone,
  rel,
  birthday,
}: SpeakerView): EntrySpeakerView => ({ name, tone, rel, birthday });

const isSameSpeaker = (
  known: EntrySpeakerView | null,
  person: SpeakerView | undefined,
) =>
  known !== null &&
  person !== undefined &&
  known.name === person.name &&
  known.tone === person.tone &&
  known.rel === person.rel &&
  known.birthday === person.birthday;

// --- the store ---

export interface WordStoreOptions {
  // An erase that did not finish: the disk can hold the data of another person.
  isEraseOwed: () => boolean;
  // The memory now knows something that the disk will never learn.
  onOutdatedDisk: () => void;
  onFullDisk: () => void;
  onChange: () => void;
  limitMs?: number;
}

export const createWordStore = ({
  isEraseOwed,
  onOutdatedDisk,
  onFullDisk,
  onChange,
  limitMs = LIMIT_MS,
}: WordStoreOptions) => {
  const disk = createDisk();
  let memory: Place = createEmptyMemory();
  let isDiskUsable = true;

  const takeContent = async (reason: unknown) => {
    // A disk that does not answer would only cost the limit once more.
    if (reason instanceof LimitError) return;
    try {
      const content = await atMost(
        disk.runTransaction('readonly', readContent),
        limitMs,
      );
      if (!isEraseOwed()) memory = createMemory(content);
    } catch {
      // The memory stays empty, and the next read of the server fills it.
    }
  };

  let leaving: Promise<void> | null = null;

  const leaveDisk = (reason: unknown): Promise<void> => {
    if (!leaving) {
      console.error('[word-store] the device gives no storage', reason);
      isDiskUsable = false;
      leaving = takeContent(reason);
      if (isQuotaError(reason)) onFullDisk();
    }
    return leaving;
  };

  const runAndLocate = async <T>(
    mode: Mode,
    work: Work<T>,
  ): Promise<{ result: T; isOnDisk: boolean }> => {
    if (isDiskUsable && !isEraseOwed()) {
      try {
        const result = await atMost(disk.runTransaction(mode, work), limitMs);
        return { result, isOnDisk: true };
      } catch (error) {
        await leaveDisk(error);
      }
    }
    await leaving;
    const result = await memory.runTransaction(mode, work);
    return { result, isOnDisk: false };
  };

  const runTransaction = async <T>(mode: Mode, work: Work<T>): Promise<T> =>
    (await runAndLocate(mode, work)).result;

  // Written at the first read, because the epoch must exist before a request.
  const readCopy = (): Promise<Copy> =>
    runTransaction('readwrite', async (transaction) => {
      const kept = await transaction.readCopy();
      if (kept) return kept;
      const copy = createCopy();
      await transaction.writeCopy(copy);
      return copy;
    });

  const writeForSession = async (
    epoch: string,
    work: (transaction: Transaction, copy: Copy) => Promise<WriteOutcome>,
  ): Promise<WriteOutcome> => {
    const outcome = await runTransaction('readwrite', async (transaction) => {
      const copy = await transaction.readCopy();
      if (copy?.epoch !== epoch) return 'erased' as const;
      return work(transaction, copy);
    });
    if (outcome === 'kept') onChange();
    return outcome;
  };

  // A change that the server accepted.
  const applyChange = async (epoch: string, work: Work<unknown>) => {
    const outcome = await writeForSession(epoch, async (transaction, copy) => {
      await transaction.writeCopy({ ...copy, revision: copy.revision + 1 });
      await work(transaction);
      return 'kept';
    });
    // Also 'erased': a disk that stopped answering leaves an empty memory with
    // another epoch.
    if (!isDiskUsable) onOutdatedDisk();
    return outcome;
  };

  const readFeed = (
    atLeast: number,
    through: WordKey | null,
  ): Promise<KeptPage> =>
    runTransaction('readonly', async (transaction) => {
      const words: FeedEntryView[] = [];
      let hasMore = false;
      await transaction.walk((word) => {
        const isEnough =
          words.length >= atLeast &&
          (through === null || isOlderThan(word, through));
        if (isEnough) hasMore = true;
        else words.push(word);
        return !isEnough;
      });
      const copy = await transaction.readCopy();
      return { words, hasMore, isComplete: copy?.isComplete === true };
    });

  const readEpoch = async () => {
    const { result, isOnDisk } = await runAndLocate(
      'readonly',
      async (transaction) => (await transaction.readCopy())?.epoch ?? null,
    );
    return { epoch: result, isOnDisk };
  };

  const readMoments = async (limit: number) => {
    const { result, isOnDisk } = await runAndLocate(
      'readonly',
      async (transaction) => {
        const newestFirst: string[] = [];
        await transaction.walk(({ media }) => {
          if (media?.status === 'ready') newestFirst.push(media.mediaId);
          return newestFirst.length < limit;
        });
        const copy = await transaction.readCopy();
        return {
          epoch: copy?.epoch ?? null,
          isComplete: copy?.isComplete === true,
          newestFirst,
        };
      },
    );
    return { ...result, isOnDisk };
  };

  const readWord = (id: string): Promise<FeedEntryView | null> =>
    runTransaction(
      'readonly',
      async (transaction) => (await transaction.readWord(id)) ?? null,
    );

  // The answer holds every word from its cursor to its last word, or to the end.
  // So a kept word in that window that is not in the answer is gone.
  const writePage = (
    page: FeedResponse,
    { cursor, asked, isWholeRead }: PageWrite,
  ) =>
    writeForSession(asked.epoch, async (transaction, copy) => {
      if (copy.revision !== asked.revision) return 'stale';
      const isFirst = cursor === null;
      const isLast = page.nextCursor === null;
      const oldest = page.entries.at(-1);
      const isJoined =
        oldest !== undefined &&
        (await transaction.readWord(oldest.id)) !== undefined;
      await transaction.removeWindow(
        cursor === null ? null : keyOfCursor(cursor),
        isLast || !oldest ? null : oldest,
      );
      await Promise.all(page.entries.map(transaction.writeWord));

      let { isComplete } = copy;
      if (isLast) isComplete ||= isFirst || isWholeRead;
      // Words can be missing between this page and the kept ones.
      else if (isFirst) isComplete &&= isJoined;
      await transaction.writeCopy({ ...copy, isComplete });
      return 'kept';
    });

  // A single word cannot be stored next to a hole: the feed would show it as
  // the next one.
  const writeReadWord = (word: FeedEntryView, asked: Copy) =>
    writeForSession(asked.epoch, async (transaction, copy) => {
      if (copy.revision !== asked.revision) return 'stale';
      const isKept = (await transaction.readWord(word.id)) !== undefined;
      if (isKept || copy.isComplete) await transaction.writeWord(word);
      return 'kept';
    });

  const addWord = (word: FeedEntryView, epoch: string) =>
    applyChange(epoch, async (transaction) => {
      const kept = await transaction.readWord(word.id);
      if (kept && kept.updatedAt > word.updatedAt) return;
      await transaction.writeWord(word);
      await putLastUsedFirst(transaction, word.sid, epoch);
    });

  // Only a word that is still here: its deletion can overtake this answer. The
  // moment stays, because it can be newer than the answer.
  const changeWord = (entry: EntryView, epoch: string) =>
    applyChange(epoch, async (transaction) => {
      const kept = await transaction.readWord(entry.id);
      if (!kept || kept.updatedAt > entry.updatedAt) return;
      await transaction.writeWord({ ...kept, ...entry, media: kept.media });
    });

  const removeMoment = (id: string, epoch: string, mediaId?: string) =>
    applyChange(epoch, async (transaction) => {
      const kept = await transaction.readWord(id);
      if (!kept) return;
      if (mediaId !== undefined && kept.media?.mediaId !== mediaId) return;
      await transaction.writeWord({ ...kept, media: null });
    });

  const showMoment = (id: string, media: MediaView, epoch: string) =>
    applyChange(epoch, async (transaction) => {
      const kept = await transaction.readWord(id);
      if (!kept || kept.media?.mediaId === media.mediaId) return;
      await transaction.writeWord({ ...kept, media });
    });

  const removeWord = (id: string, epoch: string) =>
    applyChange(epoch, (transaction) => transaction.removeWord(id));

  const applyPeopleChange = (
    epoch: string,
    changeWords: Work<unknown>,
    changePeople: (people: PersonView[]) => PersonView[],
  ) =>
    applyChange(epoch, async (transaction) => {
      const copy = await transaction.readCopy();
      if (!copy) return;
      const { peopleRevision = 0 } = copy;
      await transaction.writeCopy({
        ...copy,
        peopleRevision: peopleRevision + 1,
      });
      const people = await readPeopleOfCopy(transaction);
      if (people) {
        await transaction.writePeople({ epoch, people: changePeople(people) });
      }
      await changeWords(transaction);
    });

  const addPerson = (person: SpeakerView, epoch: string) =>
    applyPeopleChange(
      epoch,
      async () => {},
      (people) => [
        ...people.filter(({ id }) => id !== person.id),
        { ...person, wordCount: 0 },
      ],
    );

  const changePerson = (person: SpeakerView, epoch: string) =>
    applyPeopleChange(
      epoch,
      (transaction) =>
        changeWordsOf(transaction, person.id, (word) => ({
          ...word,
          speaker: toSpeakerOnWord(person),
        })),
      (people) =>
        people.map((kept) =>
          kept.id === person.id ? { ...kept, ...person } : kept,
        ),
    );

  const removePerson = (personId: string, epoch: string) =>
    applyPeopleChange(
      epoch,
      (transaction) =>
        changeWordsOf(transaction, personId, (word) => ({
          ...word,
          sid: null,
          speaker: word.speaker && {
            ...word.speaker,
            rel: null,
            birthday: null,
          },
        })),
      (people) => people.filter(({ id }) => id !== personId),
    );

  const readPeople = () => runTransaction('readonly', readPeopleOfCopy);

  const writePeople = (
    people: PersonView[],
    asked: Copy,
  ): Promise<WriteOutcome> =>
    runTransaction('readwrite', async (transaction) => {
      const copy = await transaction.readCopy();
      if (copy?.epoch !== asked.epoch) return 'erased';
      if (copy.revision !== asked.revision) return 'stale';
      await transaction.writePeople({ epoch: copy.epoch, people });
      return 'kept';
    });

  const removeOutdatedPeople = () =>
    runTransaction('readwrite', async (transaction) => {
      const isOfCopy = (await readPeopleOfCopy(transaction)) !== null;
      if (!isOfCopy) await transaction.removePeople();
    });

  const agreesWithWords = (people: PersonView[]) =>
    runTransaction('readonly', async (transaction) => {
      const byId = new Map(people.map((person) => [person.id, person]));
      let isSame = true;
      await transaction.walk(({ sid, speaker }) => {
        isSame = sid === null || isSameSpeaker(speaker, byId.get(sid));
        return isSame;
      });
      return isSame;
    });

  // A change whose answer does not show the word.
  const noteChange = (epoch: string) => applyChange(epoch, async () => {});

  const readAccount = (): Promise<KeptAccount | null> =>
    runTransaction(
      'readonly',
      async (transaction) => (await transaction.readAccount()) ?? null,
    );

  // 'other': the kept data belongs to somebody else, and nothing was written.
  const writeAccount = async (
    account: KeptAccount,
    epoch: string,
  ): Promise<'kept' | 'other' | 'erased'> => {
    let isKnown = false;
    const outcome = await runTransaction('readwrite', async (transaction) => {
      const copy = await transaction.readCopy();
      if (copy?.epoch !== epoch) return 'erased';
      const kept = await transaction.readAccount();
      isKnown = kept !== undefined;
      if (kept && kept.email !== account.email) return 'other';
      await transaction.writeAccount({ ...kept, ...account });
      return 'kept';
    });
    // Nobody can say whose words the disk holds.
    if (!isDiskUsable && !isKnown) onOutdatedDisk();
    return outcome;
  };

  const forgetMemory = () => {
    memory = createEmptyMemory();
  };

  // `onClean` also runs when the disk finishes after the limit.
  const eraseAll = async (onClean: () => void) => {
    forgetMemory();
    const cleaning = disk.runTransaction('readwrite', eraseWork).then(onClean);
    try {
      await atMost(cleaning, limitMs);
    } catch (error) {
      cleaning.catch(() => {});
      console.error('[word-store] the erase did not finish', error);
    }
    onChange();
  };

  return {
    readCopy,
    readEpoch,
    readMoments,
    readFeed,
    readWord,
    writePage,
    writeReadWord,
    addWord,
    changeWord,
    removeMoment,
    showMoment,
    removeWord,
    noteChange,
    addPerson,
    changePerson,
    removePerson,
    readPeople,
    writePeople,
    removeOutdatedPeople,
    agreesWithWords,
    readAccount,
    writeAccount,
    forgetMemory,
    eraseAll,
  };
};
