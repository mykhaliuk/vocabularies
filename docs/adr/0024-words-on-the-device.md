# ADR-0024: the device keeps a full copy of the words

- Status: Accepted
- Date: 2026-12-23
- Refs: VKB-127, VKB-132, `openspec/specs/words-on-device/spec.md`; follows
  ADR-0023 and replaces its one-hour cache of the API

## Context

ADR-0023 makes the app open without a network and leaves the data to a later
decision. The owner decided that all the words stay on the device (D2) and that the
last edit wins for the whole entry (D5). The words are personal: they name relatives,
with birthdays and stories. The server is serverless and pages through the words by a
keyset. It keeps no record of deletions.

## Decision

- The device keeps **all the words** of the signed-in person and their account in
  IndexedDB, through the small library `idb`. The sync logic is ours.
- The copy is **disposable**. The server is the only source of truth. The app reads
  all the words again to bring the copy up to date, so a deletion needs no record on
  the server.
- The copy **lives as long as the session**. Sign-out, a 401, a new sign-in and
  another account erase it. If an erase fails, nobody reads the copy until it succeeds.
  A session that expired while the device had no network does not erase it yet.
- The data is **not encrypted by the app**. The app would have to keep the key next to
  the data. The lock and the encryption of the phone protect it, as they protect the
  session itself.
- Signed addresses of moments are never stored.
- The service worker does not store answers of the API any more. There is one copy of
  the words, and one place erases it.

## Consequences

- A person reads all their words without a network, and the feed opens without a wait
  inside the app.
- Somebody with the unlocked phone can read the words until the person signs out, also
  without a network. A lost phone cannot be cleared from a distance while it has no
  network.
- Each full read costs one request for 50 words. VKB-136 replaces it when this becomes
  slow; that needs records of deletions and a migration.
- Work that waits to be sent (VKB-134) must not live in this store, because this store
  can be erased at any time.
- The browser can remove the data. Only the next sync brings it back.

## Alternatives rejected

- **A complete local-first engine** — it needs its own server or database replication,
  and the deployment does not offer them.
- **`metarhia/globalstorage`** — its sync is not written, and it cannot store data on
  iPhones before Safari 26.
- **A longer cache of the API in the worker** — it holds only the pages that the person
  opened, it cannot change one word, and an old answer looks like a new one.
- **`localStorage`** — small, blocks the screen, and has no transactions between tabs.
- **IndexedDB without a library** — possible, but the wrapper would be the same code
  that `idb` already is.
- **Only the latest words** — text is small, and the owner chose all of them.
