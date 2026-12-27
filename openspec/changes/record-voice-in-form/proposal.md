No ticket yet (the launch runs without tickets).

## Why

The voice is what the product is for, but the word form takes only a file that exists. On an
iPhone the picker offers the camera, the library and the files, and no sound recorder, so a
person must record in another app, save the file and find it again. ADR-0009 left recording out
because of the risks on iOS. A test on the owner's iPhone (iOS 27.2) on 2026-12-26 answered the
main one: from the Home Screen, 180.1 seconds were recorded and 180.1 seconds were in the file.

## What Changes

- The word form gets one large button, "record their voice". The upload stays, as a line below it.
- During a recording the form shows the time, the loudness of the voice and "Stop". It stops by
  itself at the limit for audio, and counts down the last 10 seconds.
- After it, the person listens, records again or removes it. The first recording stays until the
  new one is done.
- A recording that is interrupted keeps what was said until then, and the form says so.
- When the microphone is refused, the form says it and offers another try or the upload.
- "Keep" waits until the recording is stopped. After "Keep", a recording goes the way of each
  other file: with a new word also without a network, with a word that exists only with one.
- "Replace" on a clip that was not recorded in this form opens the same choice, record or upload.
- The test page `/dev/recorder-spike` and its manifest are removed.

The screens were agreed with the owner on a mock-up on 2026-12-27 (layout A). The choice behind
"Replace" was not in the mock-up.

## Capabilities

### New Capabilities

- `voice-recording`: how a person records a voice in the word form, from the tap to the clip that
  waits for "Keep".

### Modified Capabilities

None. `recordings-waiting-to-send` starts at "Keep" and does not change.

## Non-goals

- **Video from a camera inside the app.** The picker of the phone does this.
- **Recording while the app is in the background or the screen is locked.**
- **Pause and continue, cutting, or removing noise.**
- **Saving a recording before "Keep".** If the system closes the app first, the recording is lost
  with the text of the form, as today.
- **Fewer permission questions.** The phone decides; the owner accepts a question each time.

## Impact

- Client only: `components/compose/MediaAttach.vue` and `Sheet.vue`, a new composable, a row that
  moves out of `components/feed/AudioPlayer.vue`, three locale files.
- No change of the server, the database, the outbox or the service worker. No new package.
- ADR-0029 replaces the part "no in-browser recording" of ADR-0009. `ROADMAP.md` and the
  glossary follow.
- Release: it touches no stored data. `dev` first only for the check on the iPhone.
