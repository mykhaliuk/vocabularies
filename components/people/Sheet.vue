<script setup lang="ts">
import type { PersonView, SpeakerView } from '~/server/utils/speaker-view';

const props = defineProps<{ open: boolean; person: PersonView | null }>();

const emit = defineEmits<{
  close: [];
  saved: [SpeakerView];
  removed: [string];
}>();

const { t } = useI18n();

const { name, rel, birthday, canSend, fill, readId, readFields, takeChanges } =
  usePersonDraft();
const isRemovalAsked = ref(false);
const work = ref<'save' | 'remove' | null>(null);
const isListRead = ref(true);
const message = ref('');
let opening = 0;

const isBusy = computed(() => work.value !== null || !isListRead.value);
const canSave = computed(() => canSend.value && !isBusy.value);

const saveLabel = computed(() => {
  if (!isListRead.value) return t('app.people.checking');
  if (props.person === null) {
    return work.value === 'save'
      ? t('app.compose.speaker.adding')
      : t('app.compose.speaker.add');
  }
  return work.value === 'save' ? t('app.people.saving') : t('app.people.save');
});

const sheet = useTemplateRef<HTMLElement>('sheet');
const fields = useTemplateRef<{ focusName: () => void }>('fields');
const consequence = useTemplateRef<HTMLElement>('consequence');

watch(
  () => props.open,
  async (isOpen) => {
    if (!isOpen) return;
    opening += 1;
    fill(props.person);
    isRemovalAsked.value = false;
    isListRead.value = true;
    message.value = '';
    await nextTick();
    if (props.person === null) fields.value?.focusName();
    else sheet.value?.focus();
  },
);

const dismiss = () => {
  if (work.value === null) emit('close');
};

const explain = (failure: PersonFailure) => {
  if (failure === 'gone') return t('app.people.gone');
  return props.person === null
    ? t('app.people.addUnconfirmed')
    : t('app.people.unconfirmed');
};

const waitForList = async (listRead: Promise<unknown>) => {
  const failedOpening = opening;
  isListRead.value = false;
  await listRead;
  if (opening === failedOpening) isListRead.value = true;
};

const sendChange = async (
  kind: 'save' | 'remove',
  change: () => Promise<PersonOutcome>,
) => {
  work.value = kind;
  message.value = '';
  const { person, failure, listRead } = await change();
  work.value = null;
  if (failure === null) return { person };
  message.value = explain(failure);
  void waitForList(listRead);
  return null;
};

const save = async () => {
  if (!canSave.value) return;
  const { person } = props;
  const changes = takeChanges();
  if (person !== null && Object.keys(changes).length === 0) {
    emit('close');
    return;
  }
  const outcome = await sendChange('save', () =>
    person
      ? changePerson(person.id, changes)
      : addPerson(readId(), readFields()),
  );
  if (!outcome?.person) return;
  emit('saved', outcome.person);
  emit('close');
};

const remove = async () => {
  const { person } = props;
  if (person === null || isBusy.value) return;
  if (!isRemovalAsked.value) {
    isRemovalAsked.value = true;
    await nextTick();
    consequence.value?.scrollIntoView({ block: 'end' });
    return;
  }
  const outcome = await sendChange('remove', () => removePerson(person.id));
  if (outcome === null) return;
  emit('removed', person.id);
  emit('close');
};

const onKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && props.open) dismiss();
};

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <div
    class="person-sheet"
    :class="{ 'person-sheet--open': open }"
    :aria-hidden="!open"
    :inert="!open"
  >
    <div class="person-sheet__scrim" @click="dismiss" />

    <section
      ref="sheet"
      class="person-sheet__panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="person-sheet-title"
      tabindex="-1"
    >
      <div class="person-sheet__grab" aria-hidden="true" />

      <div class="person-sheet__head">
        <VAvatar
          v-if="person"
          :name="person.name"
          :tone="person.tone"
          :size="44"
        />
        <h2 id="person-sheet-title" class="person-sheet__title">
          {{ person ? person.name : t('app.people.addSomeone') }}
        </h2>
      </div>

      <form class="person-sheet__form" @submit.prevent="save">
        <PeopleFields
          ref="fields"
          v-model:name="name"
          v-model:rel="rel"
          v-model:birthday="birthday"
        />

        <p v-if="message" class="person-sheet__message" role="alert">
          {{ message }}
        </p>

        <div class="person-sheet__acts">
          <VButton
            type="submit"
            size="lg"
            class="person-sheet__save"
            :disabled="!canSave"
          >
            {{ saveLabel }}
          </VButton>
          <button
            type="button"
            class="person-sheet__quiet"
            :disabled="work !== null"
            @click="dismiss"
          >
            {{ t('app.compose.cancel') }}
          </button>
        </div>
      </form>

      <template v-if="person">
        <button
          type="button"
          class="person-sheet__quiet person-sheet__remove"
          :class="{ 'person-sheet__remove--asked': isRemovalAsked }"
          :disabled="isBusy"
          @click="remove"
        >
          <template v-if="work === 'remove'">
            {{ t('app.people.removing') }}
          </template>
          <template v-else-if="isRemovalAsked">
            {{ t('app.people.removeConfirm') }}
          </template>
          <template v-else>{{ t('app.people.remove') }}</template>
        </button>
        <p ref="consequence" class="person-sheet__consequence" role="status">
          {{ isRemovalAsked ? t('app.people.removeConsequence') : '' }}
        </p>
      </template>
    </section>
  </div>
</template>

<style scoped>
.person-sheet {
  position: fixed;
  inset: 0;
  z-index: 60;
  pointer-events: none;
}

.person-sheet--open {
  pointer-events: auto;
}

.person-sheet__scrim {
  position: absolute;
  inset: 0;
  background: var(--scrim);
  opacity: 0;
  transition: opacity var(--dur-base) var(--ease-out);
}

.person-sheet--open .person-sheet__scrim {
  opacity: 1;
}

.person-sheet__panel {
  position: absolute;
  inset: auto 0 0;
  box-sizing: border-box;
  max-width: var(--app-column);
  max-height: 92%;
  margin-inline: auto;
  padding: 12px 18px calc(16px + var(--safe-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  border-top-left-radius: var(--r-xl);
  border-top-right-radius: var(--r-xl);
  outline: 0;
  background: var(--surface);
  visibility: hidden;
  transform: translateY(110%);
  transition:
    transform var(--dur-slow) var(--ease-out),
    visibility 0s var(--dur-slow);
}

.person-sheet--open .person-sheet__panel {
  box-shadow: var(--shadow-lg);
  visibility: visible;
  transform: translateY(0);
  transition: transform var(--dur-slow) var(--ease-out);
}

.person-sheet__grab {
  width: 40px;
  height: 4px;
  margin: 0 auto 16px;
  border-radius: var(--r-pill);
  background: var(--hairline-2);
}

.person-sheet__head {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: 18px;
}

.person-sheet__title {
  min-width: 0;
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--w-semibold);
  line-height: var(--leading-snug);
  color: var(--ink);
  overflow-wrap: anywhere;
}

.person-sheet__form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.person-sheet__message {
  margin: 0;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  color: var(--danger);
}

.person-sheet__acts {
  display: flex;
  gap: var(--space-2);
}

.person-sheet__save {
  flex: 1;
}

.person-sheet__quiet {
  min-height: 48px;
  padding: var(--space-2) var(--space-4);
  border: 0;
  border-radius: var(--r-btn);
  background: transparent;
  font-family: var(--font-sans);
  font-size: var(--text-base);
  font-weight: var(--w-medium);
  color: var(--ink-2);
  cursor: pointer;
}

.person-sheet__quiet:disabled {
  color: var(--ink-3);
  cursor: default;
}

.person-sheet__quiet:focus-visible {
  outline: 2px solid var(--primary);
}

.person-sheet__remove {
  width: 100%;
  margin-top: var(--space-2);
}

.person-sheet__remove--asked:not(:disabled) {
  font-weight: var(--w-semibold);
  color: var(--danger);
}

.person-sheet__consequence {
  margin: 0;
  scroll-margin-bottom: var(--space-4);
  text-align: center;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  color: var(--ink-2);
}

@media (prefers-reduced-motion: reduce) {
  .person-sheet__panel,
  .person-sheet--open .person-sheet__panel,
  .person-sheet__scrim {
    transition: none;
  }
}
</style>
