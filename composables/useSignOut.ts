const SIGN_OUT_WAIT_MS = 3000;

// Sign-out and sign-in navigate client-side, so in-memory data would otherwise
// survive into the next account's session.
export const clearPrivateMemory = () => {
  clearNuxtState(['feed-cache-entries', 'feed-cache-cursor'], { reset: true });
  clearNuxtData('feed');
  // Not clearNuxtState: the compose sheet is still mounted and reads these.
  const { editedEntry, editedMedia } = useCompose();
  editedEntry.value = null;
  editedMedia.value = null;
};

export const closePrivateScreen = async () => {
  try {
    if (usesAuth(useRouter().currentRoute.value)) {
      await navigateTo('/login', { replace: true });
    }
  } catch (error) {
    console.error('[session] sign-in redirect failed', error);
    window.location.replace('/login');
  }
  clearPrivateMemory();
};

const waitAtMost = (work: Promise<unknown>, limitMs: number) =>
  Promise.race([
    work,
    new Promise((resolve) => {
      setTimeout(resolve, limitMs);
    }),
  ]);

export const useSignOut = () => {
  const signingOut = ref(false);

  const signOut = async () => {
    if (signingOut.value) return;
    signingOut.value = true;
    // Left by a link whose page never started the app. It would undo this.
    takeNewSessionCookie();
    rememberLeaving();
    await purgePrivateCaches();
    await waitAtMost(deliverSignOut(), SIGN_OUT_WAIT_MS);
    signingOut.value = false;
    clearPrivateMemory();
    await navigateTo('/');
  };

  return { signingOut, signOut };
};
