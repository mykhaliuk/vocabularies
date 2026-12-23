## 1. The server

- [ ] 1.1 `server/domain/entries.ts` and `server/api/entries/index.get.ts`: the next page depends on the number of rows before duplicates are dropped, with a test that has a duplicate
- [ ] 1.2 `server/utils/entry-view.ts`: `updatedAt` in `EntryView`, as an additional field

## 2. The store

- [ ] 2.1 Add `idb`. The store module: open, the limit of each operation, `versionchange`, one new attempt after a lost connection, the four cases of the `Map`, read a page, read a word, write a window, the changes of one word, the account, erase
- [ ] 2.2 Unit tests for each row of "Late answers", the window rule, the erase and its note, on IndexedDB (`fake-indexeddb` as a dev dependency); a short test that the `Map` gives the same answers
- [ ] 2.3 `docs/GLOSSARY.md`: "kept words" and "full read"; ADR-0024 becomes Accepted when the owner agrees

## 3. The session and the account

- [ ] 3.1 The note `vocabu-erase` and the erase in the four places of `useSession.ts` and `useSignOut.ts`, at a start and at a new session; `clearPrivateMemory` clears the `Map`
- [ ] 3.2 The account from `/api/me`, from the page of the server, and from a new name or photo; another email address erases first

## 4. The sync

- [ ] 4.1 The composable: the table of triggers, one read at a time, when the copy is complete, 10 seconds for a page, the query parameter
- [ ] 4.2 `service-worker/sw.js`: remove the `/api/` routes, delete `vocabu-api` at activation. Check that a magic link still gets no limit and no copy

## 5. The screens

- [ ] 5.1 `pages/feed.vue` reads from the store: the table of states, "load more", no limit of 200, the progress bar on a return as today
- [ ] 5.2 `pages/entries/[id].vue`: its own record, then the answer; 404, 401 and other failures; the date and the check of a moment over a kept record
- [ ] 5.3 `useProfile.ts` and `useEntitlements.ts` start from the kept account
- [ ] 5.4 Each accepted change of a word reaches the store: date, compose, upload, moment, deletion, cancelled upload

## 6. Tests in `e2e/authed/`, with the server that can disappear

- [ ] 6.1 First, the present tests that wait for `/api/entries` in `vocabu-api` or read `feed-cache-entries`: move them to the store. The helper fails when the thing it reads does not exist, or "no words after sign-out" proves nothing
- [ ] 6.2 More than 50 words, then no network: all are in the feed in order, and a word that was never opened opens. The cache `vocabu-api` does not exist
- [ ] 6.3 An interrupted copy; no copy at all; a silent server; a 5xx; a kept word that answers 404
- [ ] 6.4 An account with no words does not repeat its reads; more than 50 new words from another device and one from here leave no hole. A deletion and a change here, then a launch without a network; a deletion on another device; a return to the app after 5 minutes
- [ ] 6.5 Late answers: a page after a deletion, a date after a deletion, a date after the removal of a moment, a slow read of a word after its date changed
- [ ] 6.6 Sign-out during the copy, in this tab and in another one; another person, by a link and by a code; an erase that fails, then another person with a network; an erase that ends after its limit; another account in the answer
- [ ] 6.7 Blocked IndexedDB, an open that never answers, storage that is full with words on the screen and on a new device
- [ ] 6.8 The profile, a new name and a new photo after a launch without a network, when each earlier start was rendered by the server
- [ ] 6.9 An old worker with a full `vocabu-api` cannot bring back a deleted word
- [ ] 6.10 Prove that each test fails when its part of the code is broken

## 7. Verification

- [ ] 7.1 The full set of `ci.yml`, `e2e/local`, and a build with the Vercel preset with the precache check
- [ ] 7.2 Look at the feed, a word and the profile without a network, in both themes
- [ ] 7.3 An adversarial `/code-review` pass; fix the confirmed findings
- [ ] 7.4 `openspec archive` in the same branch
- [ ] 7.5 Give the owner the steps for the phone, with a long time in the background as one of them
