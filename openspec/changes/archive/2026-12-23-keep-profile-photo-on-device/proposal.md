No ticket yet.

## Why

The profile photo downloads again on every visit to the profile tab. The owner
reported it after the release of `0a9425a`. A run with the service worker on
confirms it: three visits, three signed addresses, three downloads, and nothing
in the photo cache.

There are two causes. The server signs a new address for each request, so no
cache can match an earlier visit. The image request also has no CORS mode, so
the worker sees an answer that it does not store.

## What Changes

- After the first view, the device keeps the photo. Later visits show it at
  once, also after the app is closed and opened, with no download.
- The server says which photo is the present one. The app downloads only when
  the device does not have that photo.
- A new photo replaces the old one at once. The app keeps the file that the
  person chose, so it does not download it back.
- If the network is lost while the app is open, the kept photo still shows. After
  a cold start without a network it waits for the local account data of S2.
- Sign-out and an ended session remove the photo from the device.
- The worker's rule for storage files is deleted. It stored nothing.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `profile-screen`: the device keeps the photo, and the screen shows it when the
  server gives no answer.

## Non-goals

- **The name on the device.** S2 (VKB-132) owns local data. The name still
  waits for its request on each visit.
- **A cold start without a network.** S1 (VKB-130).
- **Audio, video and posters on the device.** VKB-133.
- **Smaller photos.** The file stays as the person uploaded it.

## Impact

- `server/utils/auth.ts`: `PublicUser` gets `avatarId`.
- `composables/useProfile.ts`, a new `composables/useKeptPhoto.ts`,
  `composables/useSignOut.ts`, `pages/profile.vue`,
  `components/profile/Identity.vue`.
- `service-worker/sw.js`: one route deleted.
- No migration, no new route, no new dependency.
