const UNAUTHORIZED = 401;

// A held sign-out would also wait for itself in /api/auth/*.
const WITHOUT_SESSION = /^\/api\/(?:auth\/|health$)/;

const readApiPath = (request: RequestInfo | URL): string | null => {
  const address = request instanceof Request ? request.url : String(request);
  const url = new URL(address, window.location.origin);
  const isApi =
    url.origin === window.location.origin && url.pathname.startsWith('/api/');
  return isApi ? url.pathname : null;
};

// Their answers show the account: a read, a new name, a new photo.
const ACCOUNT_PATHS = ['/api/me', '/api/me/avatar/confirm'];

const recordAccount = async (response: Response, askedEpoch: string) => {
  const wasSignedIn = readDeviceSession() === 'in';
  await confirmSessionOnDevice();
  const epoch = wasSignedIn ? askedEpoch : await readKeptEpoch();
  await keepAccount(await response.clone().json(), epoch);
};

// window.fetch, because Nuxt imports its $fetch and gives no place to set it up.
const watchRequests = () => {
  const originalFetch = window.fetch;
  const send = (request: RequestInfo | URL, options?: RequestInit) =>
    originalFetch.call(window, request, options);

  const sendWatched: typeof send = async (request, options) => {
    const path = readApiPath(request);
    if (path === null || WITHOUT_SESSION.test(path)) {
      return send(request, options);
    }
    if (!(await deliverSignOut())) {
      throw new TypeError('the sign-out did not reach the server yet');
    }
    const isAccount = ACCOUNT_PATHS.includes(path);
    const askedEpoch = isAccount ? await readKeptEpoch() : null;
    const revisionAtStart = readSessionRevision();
    const response = await send(request, options);
    const isLate = revisionAtStart !== readSessionRevision();
    if (isLate) return response;
    if (response.status === UNAUTHORIZED) await endSessionOnDevice();
    if (response.ok && askedEpoch !== null) {
      await recordAccount(response, askedEpoch);
    }
    return response;
  };
  window.fetch = sendWatched as typeof window.fetch;
};

const finishErase = async () => {
  if (isEraseOwed()) await eraseKeptWords(oweErase());
  if (readDeviceSession() !== null) await removeOutdatedPeople();
  await sweepMoments();
  if (readDeviceSession() !== 'in') await forgetSentRecordings();
};

export default defineNuxtPlugin(async (nuxtApp) => {
  if (takeNewSessionCookie()) await startSessionOnDevice();
  else void finishErase();

  // Before the delivery starts: the server can accept the sign-out while the
  // page still loads, and the page is private all the same.
  const isLeaving = readDeviceSession() === 'leaving';
  if (isLeaving) useState('session:confirmed').value = false;

  watchRequests();
  void deliverSignOut();
  window.addEventListener('online', () => void deliverSignOut());

  // The new value of the event, not the present one: a new sign-in passes
  // through 'out', and by now it can read 'in' again.
  window.addEventListener('storage', (event) => {
    if (!isDeviceSessionChange(event.key)) return;
    noteOutsideChange();
    if (isSignedOut(event.newValue)) void closePrivateScreen();
  });
  // Back can restore a whole page from memory, and no guard runs then.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && isSignedOut(readDeviceSession())) {
      void closePrivateScreen();
    }
  });
  if (isLeaving) nuxtApp.hook('app:suspense:resolve', closePrivateScreen);
});
