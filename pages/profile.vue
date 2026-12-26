<script setup lang="ts">
import { LogOut, RotateCcw } from 'lucide-vue-next';

definePageMeta({ layout: 'app', middleware: 'auth' });

const { t, locale, locales, setLocale } = useI18n();
useHead(() => ({ title: t('app.profile.pageTitle') }));

const { mode: themeMode, setMode: setThemeMode } = useTheme();
const { signingOut, signOut, unsent, stay, signOutAndDelete } = useSignOut();

const unsentQuestion = ref<HTMLElement | null>(null);
watch(unsentQuestion, (question) => {
  question?.scrollIntoView({ block: 'end' });
});

type LocaleCode = Parameters<typeof setLocale>[0];

const languageOptions = computed(() =>
  locales.value.map((item) => ({
    value: item.code,
    label: item.name ?? item.code,
  })),
);
const themeOptions = computed(() => [
  { value: 'system' as const, label: t('app.profile.theme.system') },
  { value: 'light' as const, label: t('app.profile.theme.light') },
  { value: 'dark' as const, label: t('app.profile.theme.dark') },
]);

const languageFailed = ref(false);
const languageError = computed(() =>
  languageFailed.value ? t('app.profile.language.error') : '',
);

const switchLanguage = async (code: LocaleCode) => {
  languageFailed.value = false;
  try {
    await setLocale(code);
  } catch (error) {
    console.error('[profile] language switch failed', error);
    languageFailed.value = true;
  }
};

const {
  profile,
  photoUrl,
  isPhotoPending,
  isLoading,
  hasLoadError,
  savingName,
  uploadingPhoto,
  isBusy,
  ready,
  retry,
  dropPhoto,
  saveName,
  uploadPhoto,
} = useProfile();
await ready;
</script>

<template>
  <div class="profile">
    <ProfileIdentity
      v-if="profile"
      :profile="profile"
      :photo-url="photoUrl"
      :is-photo-pending="isPhotoPending"
      :saving-name="savingName"
      :uploading-photo="uploadingPhoto"
      :is-busy="isBusy"
      :save-name="saveName"
      :upload-photo="uploadPhoto"
      @photo-failed="dropPhoto"
    />
    <section v-else class="profile__pending" :class="{ 'has-photo': photoUrl }">
      <img
        v-if="photoUrl"
        class="profile__photo"
        :src="photoUrl"
        alt=""
        width="88"
        height="88"
      />
      <h1 class="profile__title">{{ $t('app.nav.profile') }}</h1>
      <p v-if="isLoading" class="profile__message" role="status">
        {{ $t('app.profile.loading') }}
      </p>
      <template v-else-if="hasLoadError">
        <p class="profile__message" role="alert">
          {{ $t('app.profile.loadError') }}
        </p>
        <VButton variant="secondary" size="sm" @click="retry">
          <template #left><RotateCcw :size="16" /></template>
          {{ $t('offline.tryAgain') }}
        </VButton>
      </template>
    </section>

    <ProfilePeopleLink />

    <ProfileOptionGroup
      :title="$t('app.profile.language.title')"
      :options="languageOptions"
      :selected="locale"
      :error="languageError"
      @select="switchLanguage"
    />
    <ProfileOptionGroup
      :title="$t('app.profile.theme.title')"
      :options="themeOptions"
      :selected="themeMode"
      @select="setThemeMode"
    />

    <div class="profile__sign-out">
      <div
        v-if="unsent"
        ref="unsentQuestion"
        class="profile__unsent"
        role="alert"
      >
        <p class="profile__unsent-text">
          {{ $t('app.profile.unsent.question', unsent.count) }}
        </p>
        <VButton variant="secondary" size="lg" full @click="stay">
          {{ $t('app.profile.unsent.stay') }}
        </VButton>
        <VButton
          variant="danger"
          size="lg"
          full
          :loading="signingOut"
          @click="signOutAndDelete"
        >
          {{ $t('app.profile.unsent.confirm') }}
        </VButton>
      </div>
      <button
        v-else
        type="button"
        class="profile__sign-out-button"
        :disabled="signingOut"
        @click="signOut"
      >
        <LogOut :size="18" aria-hidden="true" />
        {{
          signingOut ? $t('app.profile.signingOut') : $t('app.profile.signOut')
        }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.profile__unsent {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  width: 100%;
  scroll-margin-bottom: 120px;
}
.profile__unsent-text {
  margin: 0;
  color: var(--fg);
  text-align: center;
}
.profile {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  width: 100%;
  max-width: var(--app-column);
  margin-inline: auto;
  padding-top: var(--space-4);
}

/* Holds the height of the loaded block, so the settings below do not move
   under the thumb when the answer arrives. */
.profile__pending {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  min-height: 184px;
  text-align: center;
}

/* The photo keeps its place when the name arrives. */
.profile__pending.has-photo {
  justify-content: flex-start;
}

.profile__photo {
  box-sizing: border-box;
  border: 1px solid var(--hairline);
  border-radius: var(--r-pill);
  object-fit: cover;
}

.profile__title {
  margin: 0;
  font-size: var(--text-xl);
  font-weight: var(--w-medium);
  color: var(--ink);
}

.profile__message {
  margin: 0;
  max-width: 36ch;
  line-height: var(--leading-normal);
  color: var(--ink-2);
}

.profile__sign-out {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
}

.profile__sign-out-button {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--tap-min);
  padding: var(--space-2) var(--space-4);
  border: 0;
  border-radius: var(--r-btn);
  background: transparent;
  color: var(--danger);
  font-family: var(--font-sans);
  font-size: var(--text-base);
  font-weight: var(--w-semibold);
  cursor: pointer;
}

.profile__sign-out-button:disabled {
  color: var(--ink-3);
  cursor: default;
}

.profile__sign-out-button:focus-visible {
  outline: 2px solid var(--primary);
}
</style>
