/* Vocabu service worker (injectManifest strategy).

   Replaces the generated SW so a failed navigation serves the friendly
   /offline page (Workbox setCatchHandler) instead of the browser's native
   offline screen. Files in storage have no route here: the
   page keeps the profile photo itself (composables/useKeptPhoto.ts).
   setCatchHandler fires solely on a *failed* request, so /offline is
   never served while online (the bug that retired the old navigateFallback). */
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { matchPrecache, precacheAndRoute } from 'workbox-precaching';
import {
  NavigationRoute,
  registerRoute,
  setCatchHandler,
} from 'workbox-routing';
import { OFFLINE_HTML } from './offline-html.js';
import { NetworkFirst, NetworkOnly } from 'workbox-strategies';
import { PWA_API_CACHE } from '../shared/pwa-caches';

const NAVIGATION_TIMEOUT_MS = 3000;
const APP_SCREENS = /^\/(feed|saved|discover|profile|login|entries\/[^/]+)\/?$/;

const createOfflinePage = () =>
  new Response(OFFLINE_HTML, {
    status: 503,
    statusText: 'Offline',
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });

// Any HTTP answer wins, an error or a redirect included. The request that lost
// keeps running: the server can still set a cookie with it.
const answerNavigation = async (event, fallbackAddress) => {
  const answer = fetch(event.request).catch(() => null);
  event.waitUntil(answer);
  const timeout = new Promise((resolve) => {
    setTimeout(resolve, NAVIGATION_TIMEOUT_MS, null);
  });
  const quickAnswer = await Promise.race([answer, timeout]);
  if (quickAnswer) return quickAnswer;
  const fallback = await matchPrecache(fallbackAddress);
  return fallback ?? (await answer) ?? createOfflinePage();
};

// No unconditional skipWaiting: a new worker waits for the user (ADR-0015).
// 'SKIP_WAITING' is the message workbox-window's messageSkipWaiting() posts.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
clientsClaim();

// Navigations to `/` go to the network first so the server-side entry-locale
// redirect (ADR-0006) and the vocabu-locale cookie are honored — `/` is also
// the PWA start_url, so without this every installed-app launch would be
// answered from the precache with the English page, bypassing the locale
// contract. Registered BEFORE precacheAndRoute (Workbox matches routes in
// registration order). Without an answer it falls back to the precached English
// landing. fetch(event.request) on a navigation returns an opaqueredirect the
// browser follows, so the 302 to /fr | /uk works through the SW.
registerRoute(
  ({ request, url, sameOrigin }) =>
    sameOrigin && request.mode === 'navigate' && url.pathname === '/',
  ({ event }) => answerNavigation(event, '/'),
);

// The screens of the app open from the precached shell when the server gives no
// answer (ADR-0023). Every other navigation keeps the offline page.
registerRoute(
  ({ request, url, sameOrigin }) =>
    sameOrigin && request.mode === 'navigate' && APP_SCREENS.test(url.pathname),
  ({ event }) => answerNavigation(event, '/app-shell'),
);

// Precache the build assets injected by vite-pwa, including the prerendered
// /offline page that the catch handler serves.
precacheAndRoute(self.__WB_MANIFEST);

// --- runtime caching ---

// /api/me* — user data, never served from cache.
registerRoute(
  ({ url, sameOrigin }) =>
    sameOrigin && /^\/api\/me(\/|$|\?)/.test(url.pathname),
  new NetworkOnly(),
  'GET',
);

// A magic link signs the person in on its first request, so it gets no limit and
// no copy: its answer can hold the confirmation code.
registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/api/auth/'),
  new NetworkOnly(),
  'GET',
);

// Other same-origin /api/* — network-first with a short timeout + tiny cache.
registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/api/'),
  new NetworkFirst({
    cacheName: PWA_API_CACHE,
    networkTimeoutSeconds: 3,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 50, maxAgeSeconds: 60 * 60 }),
    ],
  }),
  'GET',
);

// Route navigations through Workbox (NetworkOnly = always-fresh SSR, no stale
// shell) so the catch handler below can serve /offline when the network is
// gone. Without this, navigations bypass Workbox and the browser shows its
// native offline screen. Precached prerendered routes (/fr, /uk) are matched
// by precacheAndRoute above first ('/' by the network-first route at the
// top), so this only governs uncached navigations.
registerRoute(new NavigationRoute(new NetworkOnly()));

// --- offline fallback ---
// Fires only when a request fails (e.g. offline). Failed navigations get a
// self-contained offline page returned straight from the SW (inline HTML — no
// precache lookup, so no URL-normalization mismatch, and no SPA re-route since
// it isn't a Nuxt page). Anything else gets a normal network error.
setCatchHandler(async ({ request }) => {
  if (request.mode === 'navigate' || request.destination === 'document') {
    return createOfflinePage();
  }
  return Response.error();
});
