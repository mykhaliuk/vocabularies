import type { SpeakerView } from '~/server/utils/speaker-view';

const CHANGE_LIMIT_MS = 15_000;
const NOT_FOUND = 404;

export interface PersonFields {
  name: string;
  rel: string;
  birthday: string;
}

export type PersonFailure = 'unconfirmed' | 'gone';

export interface PersonOutcome {
  person: SpeakerView | null;
  failure: PersonFailure | null;
  listRead: Promise<unknown>;
}

const nameFailure = (error: unknown): PersonFailure =>
  readFailure(error).status === NOT_FOUND ? 'gone' : 'unconfirmed';

const runChange = async (
  send: (signal: AbortSignal) => Promise<SpeakerView | null>,
  keep: (person: SpeakerView | null, epoch: string) => Promise<unknown>,
): Promise<PersonOutcome> => {
  const epoch = await readKeptEpoch();
  try {
    const person = await withTimeLimit(CHANGE_LIMIT_MS, send);
    await keep(person, epoch);
    return { person, failure: null, listRead: Promise.resolve() };
  } catch (error) {
    console.error('[people] change failed', error);
    const listRead = readPeople();
    return { person: null, failure: nameFailure(error), listRead };
  }
};

export const addPerson = (id: string, { name, rel, birthday }: PersonFields) =>
  runChange(
    async (signal) => {
      const { speaker } = await $fetch<{ speaker: SpeakerView }>(
        '/api/speakers',
        {
          method: 'POST',
          credentials: 'include',
          body: {
            id,
            name,
            rel: rel || undefined,
            birthday: birthday || undefined,
          },
          signal,
        },
      );
      return speaker;
    },
    async (person, epoch) => person && keepNewPerson(person, epoch),
  );

const toPatch = (changes: Partial<PersonFields>) =>
  Object.fromEntries(
    Object.entries(changes).map(([field, value]) => [field, value || null]),
  );

export const changePerson = (
  personId: string,
  changes: Partial<PersonFields>,
) =>
  runChange(
    async (signal) => {
      const { speaker } = await $fetch<{ speaker: SpeakerView }>(
        `/api/speakers/${encodeURIComponent(personId)}`,
        {
          method: 'PATCH',
          credentials: 'include',
          body: toPatch(changes),
          signal,
        },
      );
      return speaker;
    },
    async (person, epoch) => person && keepChangedPerson(person, epoch),
  );

export const removePerson = (personId: string) =>
  runChange(
    async (signal) => {
      try {
        await $fetch(`/api/speakers/${encodeURIComponent(personId)}`, {
          method: 'DELETE',
          credentials: 'include',
          signal,
        });
      } catch (error) {
        if (readFailure(error).status !== NOT_FOUND) throw error;
      }
      return null;
    },
    (_person, epoch) => keepRemovedPerson(personId, epoch),
  );
