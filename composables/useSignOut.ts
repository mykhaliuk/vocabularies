const SIGN_OUT_WAIT_MS = 3000;

const FEED_STATE_KEYS = [
  'feed-cache-entries',
  'feed-has-more',
  'feed-is-complete',
];

// Sign-out and sign-in navigate client-side, so in-memory data would otherwise
// survive into the next account's session.
export const clearPrivateMemory = () => {
  clearNuxtState(FEED_STATE_KEYS, { reset: true });
  clearNuxtData('feed');
  forgetWordsInMemory();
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
    const eraseNote = oweErase();
    rememberLeaving();
    await purgePrivateData(eraseNote);
    await waitAtMost(deliverSignOut(), SIGN_OUT_WAIT_MS);
    signingOut.value = false;
    clearPrivateMemory();
    await navigateTo('/');
  };

  return { signingOut, signOut };
};
