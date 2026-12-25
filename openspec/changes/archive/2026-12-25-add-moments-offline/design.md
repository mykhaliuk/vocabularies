# Design

## Context

See `proposal.md` for the reason. What shapes the approach, read in the code at `3bc41f7`:

- S4 sends a word without a file from `vocabu-outbox` (ADR-0026). A word with a file still goes
  `POST /api/entries` with `media` → PUT → confirm, all in the form (`createEntry` in
  `composables/useMediaUpload.ts`). It has no id of its own, so a lost answer makes a second word.
- `POST /api/entries/:id/media` exists for the edit form. It mints a media id and an upload address that
  is valid for 10 minutes, and **aims** the row at the entry (`pending_entry_id`). The word gets the
  recording only when it is ready (ADR-0009). Each attach cancels the older aims, confirm accepts a row without an aim, and an
  aimed recording that fails is never shown.
- `POST /api/entries` with `media` **binds** the row to the new word at once (`entry_id`). At most one row is bound to a word
  (`media_entry_id_unique`), and the deletion of the word deletes it.
- Confirm is safe to repeat. Without the file in the bucket it answers 400 without a code, which the
  sender of S4 reads as a final refusal.
- Neither attach nor confirm compares the owner.
- `readPage` and `fetchWord` wait up to 10 seconds for a round that runs.
- The originals bucket refuses to overwrite in production, not in the local MinIO.

**Measured on 2026-12-25** in Safari of the iPhone simulator (iOS 26.5) with an MP4 of 131 MB: written to IndexedDB
and to the Cache API, Safari closed and started again, then both copies played with a seek and were uploaded in
full. A real iPhone and an installed app were not measured; the check on the phone covers them.

## Goals / Non-Goals

**Goals:** one way for a new word with a recording, with and without a network; no loss of a file that exists only on
the device without a word to the person; no change of the database schema.

**Non-Goals:** a general queue of operations; changes of existing words (VKB-136).

## Decisions

### 1. The word first, then the recording

The word goes through the present sender of S4, without `media`. Then attach → PUT → confirm. The word is safe on
the server early, its creation is already exactly-once, and an upload of minutes blocks no text. The server keeps refusing `id`
together with `media`.

*Accepted:* until the upload ends, other devices show the word first without its recording and then, from the attach on, with "processing",
as today.
*Rejected:* one request with both, as today. After a lost answer it needs a second route anyway.

`POST /api/entries` with `media` stays for open pages of the old version. The new client does not use it; its removal
is a later cleanup.

### 2. The device chooses the media id, and the server binds it at once

`POST /api/entries/:id/media` takes an optional `mediaId` (nanoid, `MEDIA_ID_PATTERN`). With it, the domain operation **binds** the row
to the entry when it mints it, as the creation of a word with media does today, and cancels no aim. It inserts, ignores each
conflict (the primary key and the one recording per word), and reads the row with this id:

| The row with this id | Answer |
| --- | --- |
| inserted now | the row and an address |
| own, bound to this entry, not confirmed | the row and a new address for the same key |
| own, bound to this entry, confirmed or settled | the row, `upload: null` |
| anything else: the entry has another recording, or the id is somebody's | 409 `ENTRY_MOMENT_CONFLICT`, which exists |

The insert first locks the entry for a key share, in the order in which a replacement takes its locks, so the two cannot block each other.

The new address signs the type and the size of the request; a type that does not fit the extension of the key is a conflict too.

Without `mediaId` the route works as before: the edit form replaces on purpose, and its upload takes the word when it is ready. So a waiting
recording never replaces one that the word has, and one that is added on purpose on any device wins (D5).

*Rejected:* an aim, as in the edit form. Four sequences then lose the recording or end in a refusal for ever: a recording that fails is
invisible, a row that lost its aim is confirmed, a failed replacement leaves the first one without an aim, and the deletion of the word leaves the
row.

### 3. The owner, and a removal that names its recording

Attach, confirm and the removal of a recording call `requireNamedOwner`, before anything else that depends on the
account: confirm refuses a key of another person with a 400, and attach spends the upload allowance. Without it, a changed account gives
`ENTRY_NOT_FOUND`, which must mean "the word was deleted".

Confirm looks for the row **before** it asks the bucket. Today a missing row and a missing file give a 400, so a recording that was removed on another
device after the attach would be created again.

`DELETE /api/entries/:id/media` takes an optional `mediaId` and then removes only that recording. A removal that waited on the
device cannot delete a newer one. A recording that is not there is a success.

### 4. The file is in the outbox database, in a store of its own

Version 2 of `vocabu-outbox` adds the store `files`: `{ id, file }`, keyed by the id of the word. The word and the file
are written and removed in **one transaction**, so neither exists alone. The file is not inside the item, because each change of
state would write it again.

The item gets `recording: { mediaId, kind, type, sizeBytes, durationSec, key, reason } | null`, and the states:

    waiting ──sent──▶ recording-waiting ──confirmed──▶ recording-sent ──ready──▶ (removed)
       │                    │   ▲
    refused          recording-refused

    the word is deleted ──▶ discarded            the recording is removed ──▶ recording-removed
    (the file goes in the same transaction, and the server is told by the sender)

A word without a recording ends after 'waiting', as today. Items of version 1 have no `recording`; the read adds null.

"Not discarded" no longer means "not sent". Each reader names its states:

| Reader | States |
| --- | --- |
| waiting cards above the feed | 'waiting', 'refused' |
| the count at sign-out, `hasUnsent`, `removeUnsent` | these, 'recording-waiting', 'recording-refused' |
| recordings laid over words | all with a recording, except 'recording-removed' |
| media hidden by its id | 'recording-removed' |
| words that the polls ignore | 'recording-waiting', 'recording-refused', 'recording-removed' |
| the interval of 30 seconds | 'waiting', 'recording-waiting', 'discarded', 'recording-removed' |

**The upgrade:** version 1 → 2 only creates `files`; `items` is created only from version 0. An open tab of the old
version closes its connection (`blocking`) and then cannot open version 2: it sends new words directly and lists none. That is
wanted, because the old sender would send a word and drop its file. After a **rollback** the same happens: waiting words are not
lost and not visible until the next release.

*Rejected:* the Cache API, which S3 uses. It works as well (measured), but it cannot write the word and the file together, and
needs a cleaning of files without a word. *Rejected:* another database, for the same reason.

**The write.** The limit grows with the size: 2 seconds and 1 more per 10 MB. The database runs other changes only after it, so they
can pass their own limit during a large write; the next round repeats them. `runTransaction` repeats today after every error; after a quota error it must not write the file again as it is. First the app
removes the copies of S3 (`giveMomentsUpForWords`, which also stops new copies until the next start), then it tries once more. The late
write after a limit removes the item and the file.

**The limit is 500 MB** for the files that the server does not have yet, checked in the same transaction. A video
of 20 seconds in 4K was measured at about 135 MB (ADR-0009), and one file can have 250 MB. The 50 MB of S3 do not fit here: a copy that
does not fit costs a download, and an original that does not fit costs the recording.

### 5. The direct way

When the write fails, the form does the same steps itself: create the word with its id, attach with the media id, PUT,
confirm, with today's progress and errors. `createEntry(input, file)` goes away. Without a
network the form stays open and says why: the recording does not fit, or the device cannot store it.

Both ids are made once per opening. "Try again" with the same text and file continues with them, and confirms first when the file can
be there already. **Any change of the text or the file after a try makes both ids new and deletes the word of that try.**
The deletion is a 'discarded' item with the time of that try, so the sender finishes it as in S4, also when the creation arrives late or the network
is gone. The item has some bytes and normally fits where the file did not. If it does not, one plain deletion is sent, and a second word is possible,
as S4 accepts for the direct way.

### 6. Uploads have a sender of their own

After each round of words, a second loop takes the recordings, oldest first, one at a time. It has its own promise, so
`waitForSending` does not see it. A new round of words can run while a file is on its way. It wakes the reads that failed, as the round of words does.

Two tabs can send the same file to the same key. That costs data and breaks nothing: the bucket refuses the second PUT in production, and
confirm can be repeated. *Rejected:* a lock between tabs. An installed app has one window, and a lock can block all tabs.

One recording:

1. If the item has a `key`, confirm first. **Any 400 means "go on"**: the file is not there. This covers a lost answer to the PUT and an app that was
   closed before the confirm.
2. Attach, 10 seconds at most. `upload: null` → it is confirmed already, go to 5. Else write the `key` of the answer to the item **before** the PUT.
3. PUT with progress. No limit for the whole; 60 seconds without progress or an answer abort it.
4. Confirm, 60 seconds at most.
5. Decision 7, then 'recording-waiting' → 'recording-sent' in one transaction. If the item changed meanwhile or the session ended, it is not brought back.

Each step reads its item again. The key comes from the answer. The item keeps its own media id also when an older server answers with another one.

| Answer | What happens |
| --- | --- |
| No answer, 401, 408, 429, `OWNER_MISMATCH` | end this loop, wait |
| 5xx, or a success without the expected body | this recording waits, go on with the next one |
| `ENTRY_NOT_FOUND` at attach | the word is gone: remove the item and the file, and the word from the copy |
| `MEDIA_NOT_FOUND` at confirm | read the word. Gone: as above. Another recording: 'recording-refused'. None: it was removed on purpose, remove the item and the file |
| `VIDEO_UPLOAD_FORBIDDEN`, `UPLOAD_TOO_LARGE`, `ENTRY_MOMENT_CONFLICT`, another code of the app, a 400 at attach | 'recording-refused' with the reason |
| The bucket refuses the PUT with a 4xx | confirm, because it can be stored already. A 400 → 'recording-refused'. A refused address can be an expired one, so its first refusal only waits |
| 408, 429 or `RequestTimeout` of the bucket | this recording waits, go on with the next one |
| A 400 at confirm after a PUT that succeeded | 'recording-refused' |
| The connection breaks during the PUT, or the bucket answers 5xx | this recording waits, go on with the next one |
| The file is not in the store | 'recording-refused', reason `lost` |

Another 4xx waits, as in S4. A 401 leaves the private screen as S4 does. A 'recording-removed' item sends the removal. A success or
`ENTRY_NOT_FOUND` ends it, but only one minute after the last attach, which can still arrive: the rule of S4 for a late creation. Before it ends, the
recording leaves the kept word, if the word still has this one.

**Tries.** The wait belongs to one recording, so a video that never ends does not hold a short audio. After a failed try the next one comes after
30 seconds, then 1, 2, 4, 8 and at most 10 minutes. The network that returns, the return to the app, a new start and "try again" end the wait, also when they come during a try that then fails. Each
try sends the whole file, often over a mobile network, and the server allows 20 attaches in 10 minutes. Refused recordings are tried once more at each
start.

`putWithProgress` and its errors move out of `useMediaUpload.ts` first, in a commit that changes no behaviour.

### 7. After the confirm the file is only a copy

When confirm answers 'processing', the app writes a view with this media id into the kept word, unless the word has it already, and raises the
revision, so a read that was asked before is stale. When it answers 'ready' or 'failed', the app reads the word. This comes before 'recording-sent'. The
two screens then follow the recording with a fresh number of checks: the feed through the kept words, and the screen of the word by reading it again.

A 'recording-sent' item goes, with its file, when the kept word shows anything else than this recording in 'processing', or when
the complete copy does not have the word. It also goes with the session: `purgePrivateData` removes all of them, and the start of the app does so when no
session is there. It is never counted as unsent.

A recording that the server cannot process is bound, so the word shows today's failure line.

### 8. Showing and playing

The app keeps a list of the recordings of the present account in memory. The feed and the screen of the word lay it over the word by id. The server says
'processing' from the attach on, before the bytes left, so **the state of the device wins until 'recording-sent'**. The two polls ignore such words;
else their five minutes would be over before the upload.

A refused recording shows its line and its two actions also when the word has another one; the player then plays the one of the server.

`MediaBlock` gets one branch for "can be played": ready, or held by this device. Its key is the media id, which is the same from "Keep" to
"ready", so the player is not mounted again and the sound goes on. Bars and dimensions come in when they are known. *Accepted:* when the server finds
another kind than the type of the file said, the player changes.

`useMomentSource` looks in the outbox first, then in the copies of S3, then on the server. Whether the recording is ready is read at
each play, because the player lives on. For one that is not ready it does not ask the server, waits for the lookup on the device also when that is slow, and a failure says that it will play after it is
processed. The video frame takes its shape from the element while the dimensions are unknown.

The mark is a line of `MediaBlock`: waits (with the CSS delay of S4), "sending 40%", or not sent with the reason and two actions. While
the word itself waits, only the mark of the word shows. The progress is known only in the tab that sends; other tabs show that it waits.

### 9. Changing the word while its recording waits

The word is on the server, so its screen and its form open. The form gets the waiting recording as the kept one. If the word has another one on the
server, the form shows that one, and the refused one is removed on the card.

- **Delete the word:** 'discarded', as in S4. The file goes in the same transaction, and this tab aborts the upload.
- **Remove the recording,** in the form or on a refused card: 'recording-removed', the file goes at once, this tab aborts the upload, and the sender tells
  the server. It works without a network and survives a restart. Until the server knows it, the app hides this recording by its id.
- **Replace the recording:** the form sends the new file as today, and the waiting one goes on. When the new one is ready, it takes the word, and
  the form's wait for it (`waitForNewMoment`) removes the waiting one from the device. If the new one fails, nothing happened to the first. If the
  app is closed in between, the first one ends in a conflict, and the person decides.

### 10. Sessions

Everything that S4 does for waiting words applies to recordings that the server does not have: bound to the owner, hidden after the session, counted at
sign-out, removed only after a yes. What the person gives up at sign-out loses its file at once and its upload is aborted. A recording whose word is on
the server becomes 'recording-removed', without content, and is finished after the next sign-in, as 'discarded' is. Sign-out waits 10 seconds for words and recordings together; a video will often not end in that time, and
the person can stay. The question and the line on the sign-in screen say "words or recordings". ADR-0027 has the decision.

## Risks / Trade-offs

- [A file waits for days, and the browser removes the data of the site] → the app asks for persistent storage, as in S4. A removed file
  is visible as "lost" only if the word survived.
- [The files of an expired session stay on the device, not encrypted] → hidden and bound to their author; accepted in ADR-0027.
- [A large upload starts by itself over a mobile network] → as today after "Keep". A choice "only over Wi-Fi" does not
  exist on iPhones: the browser does not tell the kind of the network.
- [iOS stops an upload when the app goes to the back] → it starts again from zero at the return. A video on a slow network needs the app
  open for the whole upload.
- [The browser cannot play the original, for example an AMR file or HEVC outside Apple devices] → the message of decision 8.
- [A recording that was uploaded but not confirmed stays in the bucket when the word is deleted] → as today.
- [Safari could stop a sound whose file was deleted from the database] → measured on 2026-12-25 in Safari of the iPhone simulator (iOS 26.5): an audio
  and a video went on, could be moved and started again after the deletion. The file goes at once.
- [Between "ready" and the copy of S3 the recording needs the network] → the copy starts at the same moment.

## Migration Plan

No migration of the database. The server part is compatible with the old client.

`dev` first: from the phone, an audio and a video, with and without a network, and then a count of words and recordings in the database. Then
`main`. After the release, correct forward: a rollback of the client hides waiting words and recordings until the next release, and nothing deletes
them. **Do not take the server alone back:** it then ignores `mediaId` and does not compare the owner at the attach, so an account that changes during a send
could end the wait of a recording.
