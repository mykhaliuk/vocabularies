import { noteStorageChange } from '~/utils/device-session';

const UNAUTHORIZED = 401;

const readApiPath = (request: RequestInfo | URL): string | null => {
  const address = request instanceof Request ? request.url : String(request);
  const url = new URL(address, window.location.origin);
  const isApi =
    url.origin === window.location.origin && url.pathname.startsWith('/api/');
  return isApi ? url.pathname : null;
};

// /api/auth/* works without a session. A held sign-out would also wait for
// itself there.
const needsSession = (path: string | null): path is string =>
  path !== null && !path.startsWith('/api/auth/');

const recordAnswer = async (path: string, response: Response) => {
  if (response.status === UNAUTHORIZED) await endSessionOnDevice();
  else if (response.ok && path === '/api/me') await confirmSessionOnDevice();
};

// window.fetch, because Nuxt imports its $fetch and gives no place to set it up.
const watchRequests = () => {
  const originalFetch = window.fetch;
  const send = (request: RequestInfo | URL, options?: RequestInit) =>
    originalFetch.call(window, request, options);

  const sendWatched: typeof send = async (request, options) => {
    const path = readApiPath(request);
    if (!needsSession(path)) return send(request, options);
    if (!(await deliverSignOut())) {
      throw new TypeError('the sign-out did not reach the server yet');
    }
    const revisionAtStart = readSessionRevision();
    const response = await send(request, options);
    const isLate = revisionAtStart !== readSessionRevision();
    if (!isLate) await recordAnswer(path, response);
    return response;
  };
  window.fetch = sendWatched as typeof window.fetch;
};

export default defineNuxtPlugin((nuxtApp) => {
  watchRequests();
  window.addEventListener('storage', (event) => noteStorageChange(event.key));
  window.addEventListener('online', () => void deliverSignOut());
  void deliverSignOut();

  // The server rendered this screen with the cookie of a person who signed out
  // without a network.
  nuxtApp.hook('app:suspense:resolve', async () => {
    const { currentRoute } = useRouter();
    if (readDeviceSession() !== 'leaving') return;
    if (!usesAuth(currentRoute.value)) return;
    await navigateTo('/login', { replace: true });
    nuxtApp.runWithContext(clearPrivateMemory);
  });
});
