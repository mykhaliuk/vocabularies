import { PWA_API_CACHE, PWA_AVATARS_CACHE } from '~/shared/pwa-caches';

const purgePrivateCaches = async () => {
  if (typeof caches === 'undefined') return;
  const results = await Promise.allSettled([
    caches.delete(PWA_API_CACHE),
    caches.delete(PWA_AVATARS_CACHE),
  ]);
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('[sign-out] cache purge failed', result.reason);
    }
  }
};

export const useSignOut = () => {
  const signingOut = ref(false);
  const signOutFailed = ref(false);

  const signOut = async () => {
    if (signingOut.value) return;
    signingOut.value = true;
    signOutFailed.value = false;
    try {
      await $fetch('/api/auth/logout', { method: 'POST' });
    } catch (error) {
      console.error('[sign-out] request failed', error);
      signOutFailed.value = true;
    } finally {
      signingOut.value = false;
    }
    await purgePrivateCaches();
    // Sign-out navigates client-side, so in-memory data would otherwise
    // survive into the next account's session.
    clearNuxtState(['feed-cache-entries', 'feed-cache-cursor']);
    clearNuxtData('feed');
    await navigateTo('/');
  };

  return { signingOut, signOutFailed, signOut };
};
