# Tasks

## 1. Moves that change no behaviour

- [ ] 1.1 Move `putWithProgress`, its error types and the reading of bucket errors to `utils/upload-file.ts`, in a commit of its own; `tests/unit/media-upload.test.ts` stays green without a change of its cases

## 2. Server

- [ ] 2.1 Take an optional `mediaId` in the attach route, bind at once and make the operation idempotent (design 2); API e2e: one case per row of the table, ten parallel requests give one row and one key, a replacement that is on its way wins when it is ready and leaves the first one when it fails, the old body works as before
- [ ] 2.2 Compare the owner header on attach, confirm and the removal of a recording, before the key and the allowance, and look for the row before the bucket in confirm (design 3); API e2e: a wrong owner gets `OWNER_MISMATCH` and changes nothing, a confirm for a removed row without a file answers `MEDIA_NOT_FOUND`, a request without the header works as before
- [ ] 2.3 Take an optional `mediaId` in the removal; API e2e: another recording stays, a missing one is a success
- [ ] 2.4 Regenerate the capability graph; `graph:check` and `layering:check` pass

## 3. The outbox

- [ ] 3.1 Add version 2 with the store of the files (design 4); unit tests on `fake-indexeddb`: a waiting word of version 1 survives the upgrade and is sent, a connection of version 1 closes and then fails to open, a word and its file are written and removed together
- [ ] 3.2 Add the states of the recording with the table of their readers, the 500 MB, and the write with its limit and its one repeat after a quota error (today `runTransaction` repeats after each error); unit tests: each change of state from each other state, each reader, a file over the total, one write after a quota error, a late write leaves nothing, a discarded word has no file, a change that fails during a large write is repaired by the next round
- [ ] 3.3 Write the upload sender (design 6); unit tests: one per row of the table, confirm first with a key, the key is stored before the PUT, a stalled upload, an attach and a confirm without an answer, the growing wait of one recording while the next one goes out, a deletion, a removal and an end of the session during each step, a removal before and after one minute, a recording that was removed on another device, a bucket that says "locked"
- [ ] 3.4 Join it to the rounds of the words without `waitForSending`; unit test: a read does not wait for an upload, a word that is kept during an upload is sent, a failed read starts again after the uploads

## 4. Keeping

- [ ] 4.1 Send every new word through the outbox, with or without a file, and use the same steps on the direct way (design 5); remove `createEntry` and what only it needs; unit tests: a second tap, a changed text, another file, a changed text and another file after a failed PUT and after a lost confirm give one word, also when the first creation arrives late and when the network is gone, a disk that is full with and without a network; the cases of the old way go or change
- [ ] 4.2 Say in three languages why the form stayed open; e2e: a full device with a network sends from the form, without a network it keeps the text and the file, and the word goes without the recording after its removal
- [ ] 4.3 Change the two tests of "cancelling while a word with a recording is being created" to the direct way

## 5. Showing and playing

- [ ] 5.1 Lay the recordings of the device over the feed and the screen of the word, with the mark, the progress, the refusal with its reason and its two actions (design 8), in three languages; e2e: without a network, a restart, the network returns and the recording becomes ready, progress is visible, no mark on a good network
- [ ] 5.2 Play the file of the device from "Keep" to "ready" with one player; e2e: play without a network, and playback that runs goes on while the recording becomes ready; unit test for the order of the sources; a file that the browser cannot play shows the new message
- [ ] 5.3 Measure in Safari of the iPhone simulator whether a sound goes on after its file was deleted from the database, and choose the moment of the removal. Then write the view after the confirm, and remove the copy when it is not needed (design 7); e2e: the file is gone after "ready", the open screen of a word becomes ready after a slow upload, a file that the server cannot process shows the failure line; unit tests for each reason of the removal, and "ready" is not overwritten

## 6. Sending

- [ ] 6.1 Let the unreliable server lose the answer of the bucket. E2e with the real bucket: a lost answer to the attach, to the PUT and to the confirm gives one word and one recording; the app is closed after the PUT and before the confirm, and no second PUT leaves; the connection stops in the middle of the PUT; two tabs; a word kept during a slow upload arrives first; a day of three days ago is kept
- [ ] 6.2 E2e: a refused video keeps the word and says why, and its removal leaves no file; a recording that was added on another device stays, and the waiting one is shown as not sent

## 7. Changing the word

- [ ] 7.1 Delete, remove and replace while the recording waits or is on its way (design 9); e2e: a deletion during the PUT, a replacement that succeeds, a replacement that fails after its attach, and the first one is then sent, a removal without a network and a restart shows no recording and no spinner, before and after the network returns, a word that was deleted on another device

## 8. Sessions

- [ ] 8.1 Hide, show and send after an expired session, and remove 'recording-sent' with the session; e2e: the same person returns, another person sees and plays nothing, an account that changes during the PUT, no file of a sent recording after a sign-out
- [ ] 8.2 Count recordings in the question at sign-out and in the line on the sign-in screen, in three languages; e2e: a word that is on the server with a waiting recording is counted, stay, delete during the PUT and no byte follows, no question for a sent one
- [ ] 8.3 Set ADR-0027 to accepted, and add "waiting recording" to the glossary

## 9. Whole

- [ ] 9.1 Look at the card, the screen of the word and the form in each new state, in both themes and three languages, at 390 px and 320 px, with screenshots
- [ ] 9.2 In Safari of the iPhone simulator: keep a video of more than 100 MB without a network, close Safari, play it, let it go out
- [ ] 9.3 Run every check of `ci.yml`, with the whole authed suite, and `e2e/local/run.mjs`
- [ ] 9.4 Review with the part "What to remove" and a separate review of the tests; repeat after each round of corrections

## Workflow follow-up

- Archive the change in the same branch.
- The owner pushes to `dev` first, checks on the phone, and then to `main`.
- Later cleanup: remove `media` from `POST /api/entries` when no page of the old version is open any more.
