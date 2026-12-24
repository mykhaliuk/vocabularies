<script setup lang="ts">
import { Camera, Loader2, Pencil } from 'lucide-vue-next';
import type { PhotoFailure } from '~/composables/useProfile';
import type { PublicUser } from '~/server/utils/auth';
import { DISPLAY_NAME_MAX } from '~/shared/display-name';

const props = defineProps<{
  profile: PublicUser;
  photoUrl: string | null;
  isPhotoPending: boolean;
  savingName: boolean;
  uploadingPhoto: boolean;
  isBusy: boolean;
  saveName: (name: string) => Promise<boolean>;
  uploadPhoto: (file: File) => Promise<PhotoFailure | null>;
}>();

const emit = defineEmits<{ photoFailed: [] }>();
const { t } = useI18n();

const avatarName = computed(
  () => props.profile.displayName ?? props.profile.email,
);

const isEditing = ref(false);
const draft = ref('');
const nameFailed = ref(false);
const nameInput = useTemplateRef<HTMLInputElement>('nameInput');
const editButton = useTemplateRef<HTMLButtonElement>('editButton');

const trimmedDraft = computed(() => draft.value.trim());
const canSave = computed(
  () =>
    trimmedDraft.value.length > 0 &&
    trimmedDraft.value !== props.profile.displayName &&
    !props.isBusy,
);

const startEditing = async () => {
  draft.value = props.profile.displayName ?? '';
  nameFailed.value = false;
  isEditing.value = true;
  await nextTick();
  nameInput.value?.focus();
};

const stopEditing = async () => {
  isEditing.value = false;
  await nextTick();
  editButton.value?.focus();
};

const submitName = async () => {
  if (!canSave.value) return;
  nameFailed.value = false;
  const isSaved = await props.saveName(trimmedDraft.value);
  if (isSaved) await stopEditing();
  else nameFailed.value = true;
};

const photoFailure = ref<PhotoFailure | null>(null);
const photoError = computed(() => {
  if (photoFailure.value === null) return '';
  return photoFailure.value === 'invalid-type'
    ? t('app.profile.photo.invalidType')
    : t('app.profile.photo.error');
});

const pickPhoto = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  photoFailure.value = null;
  photoFailure.value = await props.uploadPhoto(file);
  input.value = '';
};
</script>

<template>
  <section class="identity">
    <label class="identity__photo" :class="{ 'is-busy': isBusy }">
      <img
        v-if="photoUrl"
        class="identity__image"
        :src="photoUrl"
        alt=""
        width="88"
        height="88"
        @error="emit('photoFailed')"
      />
      <span v-else-if="isPhotoPending" class="identity__image" />
      <VAvatar v-else :name="avatarName" tone="rose" :size="88" />
      <span class="identity__badge" aria-hidden="true">
        <Loader2 v-if="uploadingPhoto" class="identity__spinner" :size="16" />
        <Camera v-else :size="16" />
      </span>
      <input
        class="identity__file"
        type="file"
        accept="image/png,image/jpeg"
        :aria-label="t('app.profile.photo.change')"
        :disabled="isBusy"
        @change="pickPhoto"
      />
    </label>
    <p class="identity__status" role="status">
      {{ uploadingPhoto ? t('app.profile.photo.uploading') : '' }}
    </p>
    <p v-if="photoError" class="identity__error" role="alert">
      {{ photoError }}
    </p>

    <p class="identity__email">{{ profile.email }}</p>

    <form v-if="isEditing" class="identity__form" @submit.prevent="submitName">
      <input
        ref="nameInput"
        v-model="draft"
        class="identity__input"
        type="text"
        autocomplete="name"
        :maxlength="DISPLAY_NAME_MAX"
        :placeholder="t('app.profile.name.placeholder')"
        :aria-label="t('app.profile.name.title')"
        :readonly="savingName"
        @input="nameFailed = false"
      />
      <p v-if="nameFailed" class="identity__error" role="alert">
        {{ t('app.profile.name.error') }}
      </p>
      <div class="identity__actions">
        <VButton
          variant="ghost"
          size="sm"
          :disabled="savingName"
          @click="stopEditing"
        >
          {{ t('app.profile.name.cancel') }}
        </VButton>
        <VButton
          type="submit"
          size="sm"
          :loading="savingName"
          :disabled="!canSave"
        >
          {{ t('app.profile.name.save') }}
        </VButton>
      </div>
    </form>
    <div v-else-if="profile.displayName" class="identity__name-row">
      <h1 class="identity__name">{{ profile.displayName }}</h1>
      <button
        ref="editButton"
        type="button"
        class="identity__edit"
        :aria-label="t('app.profile.name.edit')"
        @click="startEditing"
      >
        <Pencil :size="18" aria-hidden="true" />
      </button>
    </div>
    <h1 v-else class="identity__name">
      <button
        ref="editButton"
        type="button"
        class="identity__add-name"
        @click="startEditing"
      >
        {{ t('app.profile.name.add') }}
      </button>
    </h1>
  </section>
</template>

<style scoped>
.identity {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-bottom: var(--space-2);
  text-align: center;
  overflow-wrap: anywhere;
}

.identity__photo {
  position: relative;
  display: block;
  border-radius: var(--r-pill);
  cursor: pointer;
}

.identity__photo.is-busy {
  cursor: default;
}

.identity__photo:focus-within {
  outline: 2px solid var(--primary);
  outline-offset: 3px;
}

.identity__image {
  display: block;
  width: 88px;
  height: 88px;
  box-sizing: border-box;
  border: 1px solid var(--hairline);
  border-radius: var(--r-pill);
  background: var(--surface-sunk);
  object-fit: cover;
}

.identity__badge {
  position: absolute;
  right: -4px;
  bottom: -4px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--hairline-2);
  border-radius: var(--r-pill);
  background: var(--surface);
  color: var(--ink-2);
}

.identity__file {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: inherit;
}

.identity__status {
  margin: var(--space-2) 0 0;
  font-size: var(--text-sm);
  color: var(--ink-2);
}

.identity__error {
  margin: var(--space-2) 0 0;
  font-size: var(--text-sm);
  color: var(--danger);
}

.identity__name-row {
  display: flex;
  align-items: center;
  max-width: 100%;
  padding-left: var(--tap-min);
}

.identity__name {
  margin: 0;
  min-width: 0;
  font-size: var(--text-xl);
  font-weight: var(--w-medium);
  line-height: var(--leading-snug);
  letter-spacing: var(--tracking-tight);
  color: var(--ink);
}

.identity__edit {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: var(--tap-min);
  height: var(--tap-min);
  padding: 0;
  border: 0;
  border-radius: var(--r-pill);
  background: transparent;
  color: var(--ink-3);
  cursor: pointer;
}

.identity__add-name {
  min-height: var(--tap-min);
  padding: 0 var(--space-3);
  border: 0;
  border-radius: var(--r-btn);
  background: transparent;
  color: var(--ink-2);
  font: inherit;
  letter-spacing: inherit;
  cursor: pointer;
}

.identity__add-name:focus-visible,
.identity__edit:focus-visible {
  outline: 2px solid var(--primary);
}

.identity__email {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--ink-2);
}

.identity__form {
  width: 100%;
  max-width: 360px;
  margin-top: var(--space-2);
}

.identity__input {
  box-sizing: border-box;
  width: 100%;
  min-height: var(--tap-min);
  padding: var(--space-2) var(--space-3);
  border: 1.5px solid var(--hairline-2);
  border-radius: var(--r-md);
  background: var(--surface);
  color: var(--text);
  font-family: var(--font-sans);
  font-size: var(--text-base);
}

.identity__input::placeholder {
  color: var(--text-faint);
}

.identity__input:focus-visible {
  outline: none;
  border-color: var(--primary);
  box-shadow: 0 0 0 3px var(--primary-soft);
}

.identity__actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

.identity__spinner {
  animation: identity-spin 700ms linear infinite;
}

@keyframes identity-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .identity__spinner {
    animation-duration: 2400ms;
  }
}
</style>
