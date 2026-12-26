<script setup lang="ts">
import { Check, Plus } from 'lucide-vue-next';
import type { KnownSpeaker } from '~/composables/useWords';
import type { SpeakerView } from '~/server/utils/speaker-view';

const props = defineProps<{
  speakers: KnownSpeaker[];
  selected: string | undefined;
  keptName?: string;
  isKeptChosen?: boolean;
}>();

const emit = defineEmits<{
  'update:selected': [string | undefined];
  created: [SpeakerView];
}>();

const { t } = useI18n();

const { name, rel, birthday, canSend, fill, readId, readFields } =
  usePersonDraft();
const creating = ref(false);
const work = ref<'add' | 'check' | null>(null);
const hasFailed = ref(false);
let opening = 0;

const addLabel = computed(() => {
  if (work.value === 'check') return t('app.people.checking');
  return work.value === 'add'
    ? t('app.compose.speaker.adding')
    : t('app.compose.speaker.add');
});

const toggle = (id: string) => {
  emit('update:selected', props.selected === id ? undefined : id);
};

const fields = useTemplateRef<{ focusName: () => void }>('fields');

const startOpening = () => {
  opening += 1;
  work.value = null;
  hasFailed.value = false;
};

const startCreating = () => {
  startOpening();
  fill(null);
  creating.value = true;
  void nextTick(() => fields.value?.focusName());
};

const cancelCreating = () => {
  startOpening();
  creating.value = false;
};

const add = async () => {
  if (!canSend.value || work.value !== null) return;
  const ownOpening = opening;
  work.value = 'add';
  hasFailed.value = false;
  const { person, listRead } = await addPerson(readId(), readFields());
  if (person) emit('created', person);
  if (opening !== ownOpening) return;
  if (person) {
    emit('update:selected', person.id);
    cancelCreating();
    return;
  }
  hasFailed.value = true;
  work.value = 'check';
  await listRead;
  if (opening === ownOpening) work.value = null;
};

defineExpose({ resetPanel: cancelCreating });
</script>

<template>
  <div class="chips">
    <div class="chips__row">
      <button
        v-for="speaker in speakers"
        :key="speaker.id"
        type="button"
        class="chips__chip"
        :class="{ 'chips__chip--active': selected === speaker.id }"
        @click="toggle(speaker.id)"
      >
        <Check v-if="selected === speaker.id" :size="14" aria-hidden="true" />
        {{ speaker.name }}
      </button>
      <button
        v-if="keptName"
        type="button"
        class="chips__chip"
        :class="{ 'chips__chip--active': isKeptChosen }"
        @click="emit('update:selected', undefined)"
      >
        <Check v-if="isKeptChosen" :size="14" aria-hidden="true" />
        {{ keptName }}
      </button>
      <button
        v-if="!creating"
        type="button"
        class="chips__chip chips__chip--new"
        @click="startCreating"
      >
        <Plus :size="14" aria-hidden="true" />
        {{ t('app.compose.speaker.someoneNew') }}
      </button>
    </div>

    <div v-if="creating" class="chips__panel">
      <PeopleFields
        ref="fields"
        v-model:name="name"
        v-model:rel="rel"
        v-model:birthday="birthday"
      />

      <p v-if="hasFailed" class="chips__error" role="alert">
        {{ t('app.compose.speaker.createError') }}
      </p>

      <div class="chips__acts">
        <VButton size="sm" :disabled="!canSend || work !== null" @click="add">
          {{ addLabel }}
        </VButton>
        <button type="button" class="chips__cancel" @click="cancelCreating">
          {{ t('app.compose.cancel') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.chips {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.chips__row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.chips__chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 38px;
  padding: 8px 14px;
  border: 1.5px solid var(--hairline-2);
  border-radius: var(--r-pill);
  background: var(--surface);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: var(--w-semibold);
  color: var(--ink-2);
  cursor: pointer;
  transition:
    border-color var(--dur-fast),
    background var(--dur-fast),
    color var(--dur-fast);
}

.chips__chip--active {
  border-color: var(--primary);
  background: var(--primary-soft);
  color: var(--primary);
}

.chips__chip--new {
  border-style: dashed;
  color: var(--ink-3);
}

.chips__panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px;
  border: 1.5px solid var(--primary-soft-border);
  border-radius: var(--r-md);
  background: var(--primary-soft);
}

.chips__error {
  margin: 0;
  font-family: var(--font-sans);
  font-size: 13px;
  color: var(--danger);
}

.chips__acts {
  display: flex;
  align-items: center;
  gap: 8px;
}

.chips__cancel {
  min-height: var(--tap-min);
  padding: 8px 10px;
  border: 0;
  background: transparent;
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: var(--w-medium);
  color: var(--ink-2);
  cursor: pointer;
}

@media (prefers-reduced-motion: reduce) {
  .chips__chip {
    transition: none;
  }
}
</style>
