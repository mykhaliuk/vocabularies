## 1. A replaced moment plays its new recording

- [x] 1.1 A failing test: replace a moment on the word screen and in the feed; the player plays the new one without a reload, also when the person goes back to the feed right after the save
- [x] 1.2 `MediaBlock.vue` keys the players, and `useEntryPlayback.ts` keys its URLs, by the `mediaId` of the answer. The present player specs stay green
- [x] 1.3 One poll outside the screens after a save with a new file, not after a change of the text. 1.1 passes

## 2. The test harness

- [x] 2.1 The unreliable server stands before the bucket, for addresses from the API and from the HTML of the word screen. The offline scenarios of section 6 prove it
- [x] 2.2 Try an offline relaunch in WebKit, and add the new video spec to both patterns of `playwright.authed.config.ts`. If the relaunch does not work there, test the video without it and write that down in design.md

## 3. The store of the files

- [x] 3.1 `utils/word-store.ts`: `{ epoch, isOnDisk }` from one call, and a report of a full disk that also reads `transaction.error`. Unit tests for a stall, an owed erase and a quota error
- [x] 3.2 The pure choice of what to keep, download and remove. Unit tests: the number, the bytes, a new moment against old ones at the limit, orphans, a known size that does not fit, incomplete words, a replaced moment, a moment that is not ready
- [x] 3.3 The files: one cache per epoch, read, write with the table of checks, sweep. The sweep runs in `purgePrivateData` and at each start. Add the caches to `sign-out.spec.ts`. Checked by 6.4
- [x] 3.4 ADR-0025 is Accepted, with the numbers of the owner; `docs/GLOSSARY.md`: "kept moments"

## 4. The download

- [x] 4.1 The run: triggers, the choice, one time limit, one set of failures. Checked by 6.2 and 6.5
- [x] 4.2 Space: the lowered limit of the page and the two removals. Checked by 6.5
- [x] 4.3 Regenerate `docs/capability-graph.md`; `graph:check` passes

## 5. The players

- [x] 5.1 First, the present player specs block the copy, and stay green with no other change
- [x] 5.2 The shared source of an attempt with its reasons and time limits, a late lookup and a source that stays silent. Unit tests for each row of the table in design.md
- [x] 5.3 Both players use it; no failure is shown during a retry; object URLs are revoked. Checked by 6.2 and 6.6
- [x] 5.4 The message without a connection, in three languages, in both players. `i18n:check` passes

## 6. Tests in `e2e/authed/`, with the server and the bucket out of reach

- [x] 6.1 A moment that is not on the device yet streams at once: the present player specs, which block the copy
- [x] 6.2 Audio in Chromium and video in WebKit: never played, then no network, it plays with no request. The network is lost during the body of the newest file and returns without a reload: that file arrives. A moment that becomes ready while the app is open
- [x] 6.3 With all other files there, a word deleted here and one deleted on another device: the file is gone. A replaced moment: the new file is there and the old one is not
- [x] 6.4 Sign-out during a download, in this tab and in another one. A removal that fails, then a start without a sign-in, and then another person
- [x] 6.5 A file that breaks half-way: the others arrive, and the number of requests stays the same during a poll. No space for a moment: a few small files stay, and a poll causes no more requests. Words that do not fit: the moments go. An older moment that does not fit is asked for once. A word store that stalls during a run loses no kept file. Blocked storage: the words and the streaming work, with no request for a copy
- [x] 6.6 A kept file that does not play gives way to the network. No file and no network shows the new message; a second tap with the network back plays
- [x] 6.7 Prove that each test fails when its part of the code is broken

## 7. Verification

- [x] 7.1 The full set of `ci.yml`, `e2e/local`, and a build with the Vercel preset with the precache check
- [x] 7.2 Look at both players at 390 px without a network, kept and not kept, in three languages and both themes
- [x] 7.3 An adversarial `/code-review` pass, a review of the tests and a pass that only removes; fix the confirmed findings
- [x] 7.4 Give the owner the steps for the iPhone: audio and video in flight mode, in the installed app

## Workflow follow-up

- `openspec archive` in the same branch.
