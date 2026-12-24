VKB-134 — https://linear.app/myka/issue/VKB-134 (epic VKB-127)

## Why

A person can read all their words and hear the newest ones without a network, but
cannot add one. "Keep" then shows an error, and the text is lost when the form or the
app closes. A child says a word once, often where there is no network, so this is the
moment when the product must not fail.

## What Changes

- A word **without a recording** is kept on the device first. The form closes at once,
  and the word is at the top of the feed. It has a "waiting to send" mark until the
  server has it.
- The word survives a restart. It goes out by itself when the network returns, when the
  app starts or comes back to the front, and every 30 seconds while it waits.
- The server creates it **exactly once**, also when an answer was lost: the device
  chooses the id of the word.
- The word keeps the day on which the person wrote it, not the day on which it was sent.
- The person can delete a word that waits.
- A word that the server refuses stays on the screen as "not sent", with "try again" and
  "delete". The form now checks the limits of the length itself, so this is rare.
- Without a network, the form offers the people who said the kept words.
- An expired session keeps the waiting words. They are hidden until the same person signs
  in, and then they go out.
- Sign-out first tries to send the waiting words. If some remain, it asks: stay, or sign
  out and delete them.

## Capabilities

### New Capabilities

- `words-waiting-to-send`: what happens to a new word between "Keep" and the server.

### Modified Capabilities

- `words-on-device`: the end of a session removes the kept copy, but not the words that
  the server does not have yet.

## Non-goals

- **A recording without a network.** VKB-135. A word with a file keeps today's path and
  its honest error.
- **Changing a word that waits, or opening its screen.** VKB-136.
- **Changing or deleting a word of the server without a network.** VKB-136.
- **A new person ("someone new") without a network.** The form says that it could not add
  them. The word can be kept without them and corrected later.
- **Sending while the app is closed.** iPhones do not allow it (D6).

## Impact

- Server: `POST /api/entries` takes two new optional fields, `id` and
  `saidAt`; it and `DELETE /api/entries/:id` compare an optional owner header. An older
  client that sends none of them works as before. No migration: `entries.id` is
  already a uuid that can be given.
- Client: a new small database on the device, the compose form, the feed, the profile, the
  sign-in screen, three locale files. No new package and no change of the service worker.
- ADR-0026 records the decision about work that waits on the device.
- **Release: `dev` first.** This is the first offline step that changes how rows are
  written.
