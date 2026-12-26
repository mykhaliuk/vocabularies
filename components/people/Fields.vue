<script setup lang="ts">
import { PERSON_NAME_MAX, PERSON_REL_MAX } from '~/shared/person-limits';
import { speakerAgeAt } from '~/shared/speaker-age';

const name = defineModel<string>('name', { required: true });
const rel = defineModel<string>('rel', { required: true });
const birthday = defineModel<string>('birthday', { required: true });

const { t } = useI18n();

const REL_SUGGESTION_KEYS = [
  'daughter',
  'son',
  'dad',
  'mum',
  'bestFriend',
] as const;

const todayIso = () => new Date().toISOString().slice(0, 10);

const birthdayHint = computed(() => {
  if (!birthday.value) return t('app.compose.speaker.hintEmpty');
  const age = speakerAgeAt(birthday.value, todayIso());
  if (!age) return t('app.compose.speaker.hintEmpty');
  const label =
    age.kind === 'newborn'
      ? t('app.feed.age.newborn')
      : age.kind === 'months'
        ? t('app.feed.age.months', { n: age.n })
        : t('app.feed.age.years', { n: age.n });
  return t('app.compose.speaker.hintFilled', { age: label });
});

const nameInput = useTemplateRef<HTMLInputElement>('nameInput');

defineExpose({ focusName: () => nameInput.value?.focus() });
</script>

<template>
  <div class="person">
    <div class="person__field">
      <label class="person__label" for="speaker-name">
        {{ t('app.compose.speaker.nameLabel') }}
      </label>
      <input
        id="speaker-name"
        ref="nameInput"
        v-model="name"
        :maxlength="PERSON_NAME_MAX"
        class="person__input"
        :placeholder="t('app.compose.speaker.namePlaceholder')"
        autocomplete="off"
      />
    </div>

    <div class="person__field">
      <label class="person__label" for="speaker-rel">
        {{ t('app.compose.speaker.relLabel') }}
        <span class="person__optional">
          {{ t('app.compose.speaker.optional') }}
        </span>
      </label>
      <input
        id="speaker-rel"
        v-model="rel"
        :maxlength="PERSON_REL_MAX"
        class="person__input"
        :placeholder="t('app.compose.speaker.relPlaceholder')"
        autocomplete="off"
      />
      <div v-if="!rel" class="person__suggestions">
        <button
          v-for="key in REL_SUGGESTION_KEYS"
          :key="key"
          type="button"
          class="person__suggestion"
          @click="rel = t(`app.compose.speaker.rel.${key}`)"
        >
          {{ t(`app.compose.speaker.rel.${key}`) }}
        </button>
      </div>
    </div>

    <div class="person__field">
      <label class="person__label" for="speaker-birthday">
        {{ t('app.compose.speaker.birthdayLabel') }}
        <span class="person__optional">
          {{ t('app.compose.speaker.optional') }}
        </span>
      </label>
      <input
        id="speaker-birthday"
        v-model="birthday"
        type="date"
        max="9999-12-31"
        class="person__input"
      />
      <p class="person__hint">{{ birthdayHint }}</p>
    </div>
  </div>
</template>

<style scoped>
.person {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.person__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.person__label {
  font-family: var(--font-sans);
  font-size: 11px;
  font-weight: var(--w-bold);
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--ink-3);
}

.person__optional {
  text-transform: none;
  letter-spacing: 0;
  font-weight: var(--w-regular);
}

.person__input {
  width: 100%;
  min-width: 0;
  min-height: 48px;
  box-sizing: border-box;
  padding: 12px 13px;
  border: 1.5px solid var(--hairline-2);
  border-radius: var(--r-sm);
  outline: 0;
  background: var(--surface);
  font-family: var(--font-sans);
  font-size: var(--text-base);
  color: var(--ink);
  color-scheme: light dark;
  appearance: none;
  transition: border-color var(--dur-fast);
}

.person__input::-webkit-date-and-time-value {
  margin: 0;
  text-align: left;
}

.person__input:focus {
  border-color: var(--primary);
}

.person__suggestions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 2px;
}

.person__suggestion {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 5px 11px;
  border: 1.5px solid var(--hairline-2);
  border-radius: var(--r-pill);
  background: var(--surface);
  font-family: var(--font-sans);
  font-size: 13px;
  font-weight: var(--w-medium);
  color: var(--ink-2);
  cursor: pointer;
}

.person__hint {
  margin: 0;
  font-family: var(--font-sans);
  font-size: 12.5px;
  line-height: 1.4;
  color: var(--ink-3);
}

@media (prefers-reduced-motion: reduce) {
  .person__input {
    transition: none;
  }
}
</style>
