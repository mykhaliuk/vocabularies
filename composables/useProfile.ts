import type { PublicUser } from '~/server/utils/auth';

export type PhotoFailure = 'invalid-type' | 'upload';

const PHOTO_TYPES = ['image/png', 'image/jpeg'];

const isUnauthorized = (error: unknown) =>
  (error as { statusCode?: number } | null)?.statusCode === 401;

export const useProfile = () => {
  const nuxtApp = useNuxtApp();
  const requestFetch = useRequestFetch();
  const request = useAsyncData(
    'profile',
    () => requestFetch<PublicUser>('/api/me'),
    { lazy: true },
  );
  const { data, error, status, refresh } = request;

  // Not `data` itself: a failed refresh resets it, and a refresh must not
  // empty the screen.
  const profile = ref<PublicUser | null>(data.value ?? null);
  const photoUrl = ref<string | null>(null);
  const savingName = ref(false);
  const uploadingPhoto = ref(false);

  const isLoading = computed(
    () => status.value === 'pending' && profile.value === null,
  );
  const signInFailed = ref(false);
  const hasLoadError = computed(
    () =>
      status.value === 'error' &&
      profile.value === null &&
      (!isUnauthorized(error.value) || signInFailed.value),
  );
  const isBusy = computed(() => savingName.value || uploadingPhoto.value);

  // A request can answer after the person signed out or left the screen.
  let isLeft = false;
  onScopeDispose(() => {
    isLeft = true;
  });

  const goToSignIn = async () => {
    if (isLeft) return;
    try {
      await nuxtApp.runWithContext(() => {
        clearPrivateMemory();
        return navigateTo('/login');
      });
    } catch (failure) {
      // A stale precache or a failed chunk can reject the navigation.
      console.error('[profile] sign-in redirect failed', failure);
      signInFailed.value = true;
    }
  };

  const answerFailure = async (failure: unknown) => {
    if (isUnauthorized(failure)) {
      await goToSignIn();
      return;
    }
    console.error('[profile] load failed', failure);
  };

  const loadPhoto = async () => {
    if (!profile.value?.hasAvatar) {
      photoUrl.value = null;
      return;
    }
    try {
      const { url } = await $fetch<{ url: string }>('/api/me/avatar-url');
      photoUrl.value = url;
    } catch (failure) {
      console.error('[profile] photo load failed', failure);
    }
  };

  const dropPhoto = () => {
    photoUrl.value = null;
  };

  const saveName = async (displayName: string): Promise<boolean> => {
    if (isBusy.value) return false;
    savingName.value = true;
    try {
      profile.value = await $fetch<PublicUser>('/api/me', {
        method: 'PATCH',
        body: { displayName },
      });
      return true;
    } catch (failure) {
      console.error('[profile] name save failed', failure);
      if (isUnauthorized(failure)) await goToSignIn();
      return false;
    } finally {
      savingName.value = false;
    }
  };

  const uploadPhoto = async (file: File): Promise<PhotoFailure | null> => {
    if (isBusy.value) return null;
    if (!PHOTO_TYPES.includes(file.type)) return 'invalid-type';
    uploadingPhoto.value = true;
    try {
      const { uploadUrl, key } = await $fetch<{
        uploadUrl: string;
        key: string;
      }>('/api/me/avatar', {
        method: 'POST',
        body: { contentType: file.type },
      });
      const stored = await fetch(uploadUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': file.type },
      });
      if (!stored.ok) throw new Error(`upload failed: ${stored.status}`);
      profile.value = await $fetch<PublicUser>('/api/me/avatar/confirm', {
        method: 'POST',
        body: { key },
      });
      await loadPhoto();
      return null;
    } catch (failure) {
      console.error('[profile] photo upload failed', failure);
      if (isUnauthorized(failure)) await goToSignIn();
      return 'upload';
    } finally {
      uploadingPhoto.value = false;
    }
  };

  // Awaited by the page: watchers do not run during SSR.
  const settleServerRender = async () => {
    if (!import.meta.server) return;
    await request;
    profile.value = data.value ?? null;
    if (error.value) await answerFailure(error.value);
  };

  watch(error, (failure) => {
    if (failure) void answerFailure(failure);
  });
  watch(data, (answer) => {
    if (!answer) return;
    profile.value = answer;
    void loadPhoto();
  });
  onMounted(loadPhoto);

  return {
    profile,
    photoUrl,
    isLoading,
    hasLoadError,
    savingName,
    uploadingPhoto,
    isBusy,
    ready: settleServerRender(),
    retry: () => refresh(),
    dropPhoto,
    saveName,
    uploadPhoto,
  };
};
