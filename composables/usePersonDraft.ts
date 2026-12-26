import { isValidIsoDate } from '~/shared/speaker-age';
import type { SpeakerView } from '~/server/utils/speaker-view';

const FIELDS = ['name', 'rel', 'birthday'] as const;

const toWritten = (person: SpeakerView | null): PersonFields => ({
  name: person?.name ?? '',
  rel: person?.rel ?? '',
  birthday: person?.birthday ?? '',
});

export const usePersonDraft = () => {
  const name = ref('');
  const rel = ref('');
  const birthday = ref('');
  let known = toWritten(null);
  let sentFields = new Set<keyof PersonFields>();
  let id = crypto.randomUUID();

  watch(
    [name, rel, birthday],
    () => {
      id = crypto.randomUUID();
    },
    { flush: 'sync' },
  );

  const fill = (person: SpeakerView | null) => {
    known = toWritten(person);
    sentFields = new Set();
    name.value = known.name;
    rel.value = known.rel;
    birthday.value = known.birthday;
  };

  const readFields = (): PersonFields => ({
    name: name.value.trim(),
    rel: rel.value.trim(),
    birthday: birthday.value,
  });

  const takeChanges = (): Partial<PersonFields> => {
    const written = readFields();
    for (const field of FIELDS) {
      if (written[field] !== known[field]) sentFields.add(field);
    }
    return Object.fromEntries(
      [...sentFields].map((field) => [field, written[field]]),
    );
  };

  const canSend = computed(
    () =>
      name.value.trim().length > 0 &&
      (birthday.value === '' || isValidIsoDate(birthday.value)),
  );

  return {
    name,
    rel,
    birthday,
    canSend,
    fill,
    readId: () => id,
    readFields,
    takeChanges,
  };
};
