import type { UnsentWords } from './useWaitingWords';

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
  clearNuxtData(['feed', 'people']);
  forgetWordsInMemory();
  forgetWaitingWords();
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

export const useSignOut = () => {
  const signingOut = ref(false);

  const unsent = ref<UnsentWords | null>(null);

  const endSession = async (destination: string) => {
    // Left by a link whose page never started the app. It would undo this.
    takeNewSessionCookie();
    const eraseNote = oweErase();
    rememberLeaving();
    await purgePrivateData(eraseNote);
    await waitAtMost(deliverSignOut(), SIGN_OUT_WAIT_MS);
    signingOut.value = false;
    clearPrivateMemory();
    await navigateTo(destination);
  };

  const signOut = async () => {
    if (signingOut.value) return;
    signingOut.value = true;
    unsent.value = await sendBeforeSignOut();
    const isSessionOver = readDeviceSession() === 'out';
    if (isSessionOver) await closePrivateScreen();
    else if (unsent.value === null) await endSession('/');
    signingOut.value = false;
  };

  const stay = () => {
    unsent.value = null;
  };

  const signOutAndDelete = async () => {
    if (signingOut.value || unsent.value === null) return;
    signingOut.value = true;
    const isRemoved = await deleteUnsentWords(unsent.value.owner);
    await endSession(isRemoved ? '/' : '/login?error=words-left');
  };

  return { signingOut, signOut, unsent, stay, signOutAndDelete };
};
