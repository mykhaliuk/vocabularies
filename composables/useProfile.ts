import type { MeResponse, PublicUser } from '~/server/utils/auth';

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
  // The shell asks for the same account, usually before this tab opens.
  const { data: shellAccount } = useNuxtData<MeResponse>('me:entitlements');
  const { photoUrl, showKept, showCurrent, prepareChosen, drop } =
    useKeptPhoto();
  const isPhotoBroken = ref(false);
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
  const isPhotoPending = computed(
    () =>
      Boolean(profile.value?.avatarId) &&
      photoUrl.value === null &&
      !isPhotoBroken.value,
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
    isPhotoBroken.value = false;
    const id = profile.value?.avatarId;
    if (!id) {
      await drop();
      return;
    }
    await showCurrent(id);
    isPhotoBroken.value = photoUrl.value === null;
  };

  const showBeforeAnswer = async () => {
    const known = shellAccount.value ?? (await readKeptAccount());
    if (!known || isLeft || profile.value !== null) return;
    profile.value = known;
    if (known.avatarId) await showKept(known.avatarId);
    isPhotoBroken.value = photoUrl.value === null;
  };

  const dropPhoto = async () => {
    isPhotoBroken.value = true;
    await drop();
  };

  const adoptProfile = (next: PublicUser) => {
    profile.value = next;
    if (shellAccount.value) {
      shellAccount.value = { ...shellAccount.value, ...next };
    }
  };

  const saveName = async (displayName: string): Promise<boolean> => {
    if (isBusy.value) return false;
    savingName.value = true;
    try {
      adoptProfile(
        await $fetch<PublicUser>('/api/me', {
          method: 'PATCH',
          body: { displayName },
        }),
      );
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
    const showChosen = prepareChosen(file);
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
      const updated = await $fetch<PublicUser>('/api/me/avatar/confirm', {
        method: 'POST',
        body: { key },
      });
      adoptProfile(updated);
      if (updated.avatarId) await showChosen(updated.avatarId);
      isPhotoBroken.value = false;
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
    if (!failure) return;
    // The shell can have its answer by now, although this request failed.
    if (!isUnauthorized(failure)) void showBeforeAnswer();
    void answerFailure(failure);
  });
  watch(data, (answer) => {
    if (!answer) return;
    adoptProfile(answer);
    void loadPhoto();
  });
  onMounted(() => (profile.value === null ? showBeforeAnswer() : loadPhoto()));

  return {
    profile,
    photoUrl,
    isPhotoPending,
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
