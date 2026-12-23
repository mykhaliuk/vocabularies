# ADR-0025: the device keeps the newest recordings

- Status: Accepted
- Date: 2026-12-23
- Refs: VKB-127, VKB-133, `openspec/changes/keep-moments-on-device/`; follows ADR-0024.
  ADR-0009 stays as it is

## Context

ADR-0024 keeps all the words on the device, but not their recordings. The owner decided
that the newest N recordings stay on the device and that N can change (D3). Recordings
are the voices and faces of relatives, often of children. They are larger than text, and
their addresses are signed and expire.

## Decision

- The device keeps the files of the **25 newest moments**, at most **50 MB** in total,
  with one rule for audio and video.
- The **page** owns the files, in the Cache API, and plays them through object URLs. The
  service worker does not take part.
- The files **live as long as the kept words**, and so at most as long as the session. They
  are stored under the epoch of the word store, so a file whose removal failed cannot play
  in a later session.
- The app does **not encrypt** them, for the reason given in ADR-0024.
- When space is short, the recordings go first and the words stay. The app then keeps fewer
  of them on this device for up to 7 days.

## Consequences

- The newest recordings play without a network, and a kept one uses no data again.
- Somebody with the unlocked phone can play them until the person signs out, also without
  a network.
- Each device downloads each new recording once, also over a mobile network, and again
  after the kept words were erased.
- An older recording needs a network, and the player says so.

## Alternatives rejected

- **All recordings** — no bound on the storage, and the browser can then remove
  everything, the words too.
- **Only what the person played** — the first play in a place without a network fails,
  and that is the case that matters.
- **A choice for each recording** — a screen and a habit that nobody asked for yet.
- **A range-aware route in the service worker** — without a network the player has no
  signed address to ask for, so the route is never used.
- **Separate limits for audio and video** — two numbers to explain. The limit in bytes
  already stops a set of large videos.
