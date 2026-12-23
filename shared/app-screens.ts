// Every screen behind sign-in. The service worker opens them without a network,
// and the server forbids the browser to keep their HTML: it holds the words of
// one person. tests/unit/app-screens.test.ts compares the list with pages/.
export const APP_SCREENS = [
  '/feed',
  '/saved',
  '/discover',
  '/profile',
  '/entries/*',
] as const;
