VKB-133 — https://linear.app/myka/issue/VKB-133 (epic VKB-127)

## Why

All the words open without a network (VKB-132), but their audio and video do not
play: each play asks the server for a signed address. The voice is the point of the
product, and the owner decided that the newest moments stay on the device (D3).

## What Changes

- The device keeps the files of the **25 newest moments**, audio and video alike, up
  to **50 MB** in total. Both numbers are constants that are easy to change.
- The app downloads them itself, one at a time, after it read the words.
- A kept moment plays from the device, with or without a network. Any other moment
  streams as today.
- Without a network, a moment that is not on the device says so, and does not look
  broken.
- A replaced moment stops playing its old recording. Today the player can keep the old
  one until the app starts again, because it remembers the address by word.
- A file goes away when its word is deleted, when its moment is replaced or removed,
  when newer moments take its place, and when the session ends.

## Capabilities

### New Capabilities

- `moments-on-device`: which recordings the device keeps, when it gets them, and when
  it removes them.

### Modified Capabilities

- `media-playback`: a moment can play from the device, and the one further try of an
  attempt can change the source.
- `words-on-device`: its exception for audio and video points to the new capability.

## Non-goals

- **Older moments that the person played.** "Play it online, then offline" holds for
  the 25 newest moments only.
- **A choice of the person: pin a moment, a list of what is kept, or a storage screen.**
- **Posters.** No screen shows them.
- **The file that the person just chose, while the server still processes it.** This is
  checklist item 5.7, with VKB-135.
- **Adding a moment without a network.** VKB-135.
- **Downloads on Wi-Fi only.** Safari does not tell the page which network it uses.

## Impact

- Client only: `composables/`, `utils/`, `plugins/session.client.ts`, the two players,
  `MediaBlock.vue`, the word screen and the feed, three locale files. The test harness
  gets a bucket that can disappear.
- No change of the API, the database, the service worker or the storage rules, and no
  new package. The addresses come from `GET /api/media/status`, which exists.
- Each new moment is downloaded once, and again after the kept words were erased. Measured on 2026-12-23: 13 audio clips
  with 296 s in total and one video of 20 s on production; in the dev bucket a median of
  0.25 MB for audio and 2.2 MB for video, at most 4.3 MB.
- ADR-0025 records the decision about personal recordings on the device.
