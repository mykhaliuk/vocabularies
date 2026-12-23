VKB-132 — https://linear.app/myka/issue/VKB-132 (epic VKB-127)

## Why

The app opens without a network (VKB-130), but it can show words only if the
server sent them in the last hour. The product is offline-first (ADR-0023), and
the owner decided that all the words of the person stay on the device (D2). This
change adds that store. VKB-133 to VKB-136 build on it.

## What Changes

- The device keeps all the words of the signed-in person: the text, the meaning,
  the story, the date, the speaker and the description of the moment.
- The feed and the word screen show the kept words at once and then ask the
  server for changes.
- The app copies all the words after sign-in and brings the copy up to date at
  each start, when the network returns and when the person comes back to the app.
  A word that was removed on another device goes away.
- The device keeps the name, the email address and the photo reference, so the
  profile tab and the kept photo work after a launch without a network.
- The end of a session removes all of this from the device.
- The one-hour copy of the answers of the API goes away.
- The answer of the server for a word also carries the time of its last change.

## Capabilities

### New Capabilities

- `words-on-device`: which data of the person the device keeps, how the copy
  stays true, and when it is removed.

### Modified Capabilities

- `offline-launch`: the end of a session removes the kept words and the account.
- `screen-loading`: a kept copy takes the place of the loading state and of the
  message about a transient failure.
- `profile-screen`: the kept name takes the place of the message when the server
  gives no answer.

## Non-goals

- **Moments without a network.** Audio, video and posters are VKB-133.
- **A new, changed or deleted word without a network.** VKB-134 and VKB-135. These
  actions fail with today's messages.
- **Only the changes since the last sync, and records of deletions.** VKB-136. This
  change reads all the words again.
- **A faster start with a network.** The server still renders the first screen
  (ADR-0023), so a cold start can wait for it for up to 3 seconds.
- **Search, and an "offline" indicator.**

## Impact

- New: a store module in `utils/`, a sync composable, ADR-0024, the dependency
  `idb` (about 1 kB in the bundle).
- `pages/feed.vue`, `pages/entries/[id].vue`, `composables/useProfile.ts`,
  `composables/useEntitlements.ts`, `composables/useSession.ts`,
  `composables/useSignOut.ts`, `composables/useMediaUpload.ts`,
  `components/compose/Sheet.vue`, `plugins/session.client.ts`.
- `service-worker/sw.js`: no route for `/api/` any more.
- `server/utils/entry-view.ts`: one more field. `GET /api/entries` counts its rows
  before it drops duplicates. No new route, database or design-token change.
