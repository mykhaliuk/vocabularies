import type { Router } from 'vue-router';

// Session guard for the authed tab pages. Three-valued on purpose (see
// composables/useSession.ts): a 401 redirects to /login; transport failures and
// 5xx redirect only after a recorded sign-out (ADR-0023). The server stays the
// sole authority on every data request.

// Resolves when the navigation that runs this middleware is over: a redirect
// that starts earlier would act on the screen the person is leaving.
const waitForLanding = (router: Router) =>
  new Promise<void>((resolve) => {
    const stopWaiting = router.afterEach(() => {
      stopWaiting();
      resolve();
    });
  });

const leaveWhenRefused = async (router: Router) => {
  const landing = waitForLanding(router);
  if ((await probeSession()) !== 'none') return;
  await landing;
  const isRefused = readDeviceSession() === 'out';
  if (isRefused && usesAuth(router.currentRoute.value)) {
    await navigateTo('/login');
  }
};

export default defineNuxtRouteMiddleware(async (to, from) => {
  const isConfirmedByServer = useState('session:confirmed', () => false);

  if (import.meta.server) {
    const headers = useRequestHeaders(['cookie']);
    try {
      // retry: false — ofetch retries a GET once by default, which would
      // double the delay of the render-through path on a 5xx.
      await $fetch('/api/me', { headers, retry: false });
      isConfirmedByServer.value = true;
    } catch (error) {
      const status = (error as { status?: number })?.status;
      if (status === 401) return navigateTo('/login');
      console.error('[auth] session probe failed, rendering through', error);
    }
    return;
  }

  // The SSR leg above already answered for this very navigation — don't pay
  // a second probe during hydration.
  const nuxtApp = useNuxtApp();
  if (nuxtApp.isHydrating && nuxtApp.payload.serverRendered) {
    if (isConfirmedByServer.value) await confirmSessionOnDevice();
    return;
  }

  const session = readDeviceSession();
  if (session === 'leaving') return navigateTo('/login');

  // Hops between already-guarded routes (bottom-nav tab taps) skip the
  // probe too: entry into the authed area was checked, and the server
  // re-authorizes every data request anyway. Not while the app shell starts:
  // Nuxt repeats the first navigation from the same address.
  const isHop = usesAuth(from) && usesAuth(to) && !nuxtApp.isHydrating;
  if (isHop) return;

  if (session === 'in') {
    leaveWhenRefused(useRouter()).catch((error) => {
      console.error('[auth] sign-in redirect failed', error);
    });
    return;
  }

  const probed = await probeSession();
  if (canOpenApp(readDeviceSession(), probed, 'screen')) return;
  // Definite 401: hand the answer to /login so its own guard does not
  // re-probe the endpoint that just said no (useSession.ts contract).
  if (probed === 'none') markSignedOutHandoff();
  return navigateTo('/login');
});
