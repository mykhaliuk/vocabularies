VKB-135 — https://linear.app/myka/issue/VKB-135 (epic VKB-127)

## Why

A word can be kept without a network, but not together with its recording: "Keep" then
shows an error. The voice is what the product is for, and it is recorded where there is
often no network. Also, a person cannot play their own recording until the server has
processed it, and a lost answer to a word with a recording can make a second word.

## What Changes

- A new word **with a recording** is kept on the device first, with or without a network.
  The form closes at once, and the word is at the top of the feed.
- The word goes to the server first and its recording after it. A long upload does not
  hold the other words. The card shows that the recording waits, or how much of it is sent.
- The file survives a restart. It is sent by itself, and only while the app is open.
- The word and its recording arrive **exactly once**, also when an answer was lost: the
  device chooses both ids.
- The person can play their own recording at once: while it waits, while it is sent, and
  while the server processes it.
- When the server refuses the recording, the word stays, and the card offers "try again"
  and "remove the recording".
- Recordings that wait take at most 500 MB in total. If one does not fit, the app sends it
  directly. Without a network, the form stays open with the text and the file.
- An expired session keeps the waiting recordings, hidden, until their author signs in
  again. Sign-out counts them in its question.

## Capabilities

### New Capabilities

- `recordings-waiting-to-send`: what happens to the recording of a new word between "Keep"
  and the server.

### Modified Capabilities

- `words-waiting-to-send`: a new word with a recording follows the same rules as one
  without; its day comes from the device too, and the sign-out question counts recordings.
- `media-playback`: the person's own recording plays from the device before it is
  processed.

## Non-goals

- **Adding or replacing the recording of an existing word without a network.** VKB-136.
  It keeps today's way in the form.
- **Continuing an upload from where it stopped.** Each try sends the whole file.
- **Sending while the app is closed.** iPhones do not allow it (D6).
- **Making a file smaller before it is sent.**
- **Recording inside the app.** ADR-0009.

## Impact

- Server: `POST` and `DELETE /api/entries/:id/media` take an optional `mediaId`; they and
  `POST /api/media/confirm` compare the optional owner header. **No migration.** An older
  client works as before.
- Client: version 2 of the outbox database, the sender, the form, the feed card, the word
  screen, both players, sign-out, three locale files. No new package, no change of the
  service worker.
- ADR-0027 records what stays on the device, how much, and for how long.
- **Release: `dev` first**, because the way in which rows are written changes.
