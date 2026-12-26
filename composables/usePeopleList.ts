import type {
  PeopleResponse,
  PersonView,
  SpeakerView,
} from '~/server/utils/speaker-view';

export const usePeopleList = () => {
  const requestFetch = useRequestFetch();
  const request = useAsyncData(
    'people',
    () => requestFetch<PeopleResponse>('/api/speakers'),
    { immediate: import.meta.server },
  );
  const { data } = request;
  const { isHydrating, payload } = useNuxtApp();
  const isServerRendered = isHydrating && payload.serverRendered === true;

  const people = shallowRef<PersonView[] | null>(
    isServerRendered ? (data.value?.speakers ?? null) : null,
  );
  const hasFailed = ref(false);

  const settleServerRender = async () => {
    if (!import.meta.server) return;
    await request;
    people.value = data.value?.speakers ?? null;
  };

  const show = (present: PersonView[]) => {
    people.value = mergePeople(people.value ?? [], present);
  };

  const showKept = async () => {
    const kept = await readKeptPeople();
    if (kept) show(kept);
  };

  const load = async () => {
    hasFailed.value = false;
    const present = await readPeople();
    if (present) show((await readKeptPeople()) ?? present);
    else hasFailed.value = people.value === null;
  };

  const showSaved = (saved: SpeakerView) => {
    if (people.value === null) {
      void load();
      return;
    }
    const shown = people.value;
    const known = shown.find(({ id }) => id === saved.id);
    const person = { wordCount: 0, ...known, ...saved };
    people.value = known
      ? shown.map((other) => (other.id === saved.id ? person : other))
      : [...shown, person];
  };

  const drop = (personId: string) => {
    people.value = (people.value ?? []).filter(({ id }) => id !== personId);
  };

  watch(peopleVersion, showKept);
  onMounted(async () => {
    if (people.value === null) await showKept();
    await load();
  });

  return {
    people,
    hasFailed,
    ready: settleServerRender(),
    load,
    showSaved,
    drop,
  };
};
