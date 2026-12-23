VKB-130 — https://linear.app/myka/issue/VKB-130 (epic VKB-127)

## Why

The installed app does not open without a network. It shows the sign-in form
with raw keys (`login.brand`) to a person who is signed in. This happens on
each offline launch, in each language. The product is offline-first (ADR-0023),
so this is the first step to repair.

Sign-out without a network has a related fault: the app says that the person is
out, but the server does not know. When the network returns, the app opens
signed in again.

## What Changes

- The service worker opens the app when a navigation to one of its screens fails
  or waits more than 3 seconds.
- The launch from the home screen goes to the feed when the server confirmed a
  session on this device and did not refuse it since then.
- A person who signed out gets the sign-in screen, with its texts.
- The texts of all three languages are on the device after the first visit.
- Sign-out works without a network, and it is final.
- A sign-out or a 401 removes the saved answers of the API from the device.
- The answer to a magic link is never stored on the device.

## Capabilities

### New Capabilities

- `offline-launch`: what opens when the app starts without a network, in which
  language, and what sign-out means without a network.

### Modified Capabilities

None here. `screen-loading` changes in `add-profile-screen`, which limits its
"content already rendered" rule to a load that the server answers in time.

## Non-goals

- **Words on the device.** The local store is VKB-132, and it needs its own
  decision about personal data.
- **Media, new words and uploads without a network.** VKB-133 to VKB-136.
- **Sign-in without a network.** It needs the server.
- **The online rendering of any screen.** The server still renders them.
- **The landing for web visitors with a working network.**

## Impact

- `service-worker/sw.js`, `nuxt.config.js`: the shell, the timeout, the precache.
- `utils/device-session.ts` (new), `composables/useSession.ts`,
  `composables/useSignOut.ts`, `composables/useMagicLink.ts`,
  `composables/useSigninPoll.ts`, `middleware/auth.ts`,
  `components/landing/Page.vue`, `pages/login.vue`.
- `plugins/session.client.ts` (new): one place that sees every request of the
  app, so no screen handles the end of a session on the device by itself.
- A new build check for the precache addresses.
- The text "Couldn't reach the server to sign out" goes away: sign-out cannot
  fail for the person any more.
- The answer to a magic link sets one more cookie, and a sign-out that the
  database refused answers with an error. No database or design-token change.
