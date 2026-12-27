# Design

## Context

See `proposal.md` for the reason. Read in the code at `4d778ff`:

- `MediaAttach.vue` turns a picked file into a `File` and gives it to `Sheet.vue` as `update:file`.
  All that follows (`useMediaUpload`, the outbox, the server) knows only this `File`.
- The type must be one of `ALLOWED_MEDIA_CONTENT_TYPES`, compared exactly.
- The limits come from `useEntitlements`, also from the kept account without a network. The client
  must not guess them.
- The server refuses audio above 180.75 seconds (`DURATION_TOLERANCE_SEC`).
- `chooseAnother` drops the file **before** the picker opens. A file can be picked again; a
  recording cannot.
- `AudioPlayer.vue` plays a moment of a word. It needs the id of the word and of the media.
- `ComposeSheet` stays mounted for the whole life of the layout. To close it only hides it, so nothing
  is unmounted on "Cancel" or "Keep".
- For a word that exists, `attachToEntry` is a direct request. Without a network it fails.

**Measured:**

| What | Where | Result |
| --- | --- | --- |
| 3 minutes from the Home Screen | iPhone, iOS 27.2, 2026-12-26 | 180.1 s, 4.1 MB, `audio/mp4; codecs=mp4a.40.2`, one chunk per second |
| 3 minutes with the meter | same phone, 2026-12-27 | 180.0 s in the file, 4.1 MB, loudest level 0.85, the wave moves; the `AudioContext` starts `suspended` and runs after `resume()` |
| Locked screen during a recording | same, 2026-12-27 | the recording ends, and the first part plays |
| Call during a recording | same, 2026-12-27 | the recording ends when the phone rings, before an answer, and the first part plays |
| Permission | same | a question at each recording in Safari; accepted |
| `ffmpeg` of the server, with the commands of `media-process.ts` | recordings of Chromium, 2026-12-27 | MP4 with AAC, MP4 with Opus and WebM are read and transcoded |

**Not measured:** an iPhone recording on the server. Task 6.3 covers it.

## Goals / Non-Goals

**Goals:** a recording becomes a `File` and nothing after that changes; no state in which the
microphone stays on.

**Non-Goals:** a general media recorder; a second way to upload.

## Decisions

### 1. A composable owns the microphone

`composables/useVoiceRecorder.ts` holds the stream, the recorder, the meter, the screen lock and the
clock. It gives `phase` (`idle`, `asking`, `recording`, `stopping`), `elapsedSec`, `levels`, `failure`
(`refused`, `empty`), `start`, `stop` and `discard`. The end is a clip `{ file, durationSec, levels,
isCutShort }`. The panel only draws.

- One function releases all devices. Each end calls it: stop, error, discard and unmount.
- **The form closes:** the panel gives a `reset`, which the sheet calls when `isOpen` becomes false, as it
  does with `speakerChips.resetPanel()`. It discards the recording, stops the playback and clears the
  state of the panel. A discarded recording gives no file, also when its `stop` arrives later.
- **Each `start` has its own number.** A stream or a screen lock that arrives for an older one is released
  at once. The phase cannot tell this: after a new opening it is `asking` again.
- `stopping` lasts until the file exists. Without it "Keep" would save the word without the voice.
- Each reason why the microphone does not work (refused, missing, busy, a recorder that throws) is
  `refused` for the person. The error goes to the console.

*Rejected:* the logic in `MediaAttach.vue`, which already has 779 lines and cannot be tested without
a browser.

### 2. The recorder

- The type is the first supported of `audio/mp4`, `audio/webm`. With none of them the browser counts as
  one that cannot record. The file gets the part before `;`, because the phone adds the codec. Its name is
  `recording.` with the extension of the roster.
- Chunks of one second, so that an early end loses at most about one second.
- WebKit can send `error` without `stop`. An `error` asks for the end, and `stop` finishes the recording
  with its last chunk. If no `stop` arrives in 3 seconds after the request to end, counted only while the page is visible,
  the recording is finished from its chunks. A `stop` that comes later is ignored.
- The screen lock is requested **before** the microphone and not awaited: WebKit accepts it only shortly
  after a tap.
- `durationSec` is the time from the start to the request to end. The `stop` event can come after the
  phone was unlocked, and would count the locked time.
- A recording under half a second or under 1 KB is `empty`. The first chunk of an MP4 can hold only its
  header: 641 bytes in Chromium, against about 16 KB for each second of sound.
- The clip does not go through the duration check for picked files. The recorder has the limit, and
  a recording in parts states the duration 0 in the header that `readMp4DurationSec` reads.
- For the same reason the known `durationSec` goes with the file into the outbox. Without it the feed would
  show "0:00" until the server has processed the recording. A 0 in the header now counts as unknown.

### 3. The limit is checked by the clock

A timer compares the time since the start with `maxAudioDurationSec`. The server refuses above 180.75
seconds, after the person kept the word; the test gave 180.1. Browsers delay timers in hidden pages, and a
hidden page ends the recording (4).

*Rejected:* a second check at each chunk. A chunk comes only each second, so it would end each recording
up to a second early or be too late.

### 4. The app ends an interrupted recording itself

A hidden page, a muted track and an ended track all stop the recorder with `isCutShort`. A page that is
already hidden when the permission arrives does not start to record. A `mute` before the first chunk is
ignored, but a track that is still muted at the first chunk ends the recording as `refused`. In the log of
the test no such event came during a normal recording.

*Rejected:* to wait and continue. iOS takes the microphone away in the background, and a file with a
gap of unknown length is worse than a short one with a clear message. On a computer this also ends a
recording when the person changes the tab; accepted.

### 5. The meter is an extra

An `AnalyserNode` on the same stream gives one level each 100 ms for the wave. Its `AudioContext` is
resumed at the start and closed with the other devices. After the recording, `waveformBars` makes the still
wave from the same levels. Each failure is logged and gives a flat wave, from zeros: an empty list
gives no bars at all. The server still computes the real peaks (ADR-0009). On the iPhone the meter did not
harm the recording.

### 6. The row of the player moves out first

The button, the wave and the time of `AudioPlayer.vue` become `components/feed/AudioRow.vue`, in a
commit of its own without a change of behaviour.

`components/compose/RecordedClip.vue` uses it and owns the audio element and its `blob:` address. The
progress comes from the `durationSec` of the clip, because a WebM recording states an infinite duration.
It pauses on "record again", on "Keep" and when the form closes, and revokes the address when the clip
changes. The microphone is released before the recording can be played, or an iPhone plays it quietly.

*Rejected:* `AudioPlayer` with an optional word id. Its loading, refresh and failure are about signed
addresses, which a file in the form does not have.

### 7. What the panel shows

| State | Panel |
| --- | --- |
| nothing yet | record, and the line for the upload |
| asking | "waiting for the microphone…" |
| recording, stopping | time, wave, "Stop", which does nothing the second time |
| recorded | player, "record again", remove; above it the note if it was cut short |
| picked, or on the word | as today; "Replace" opens the first row of this table with a way back |
| refused or empty | the reason, "try again", "upload a clip" |
| refused, empty, or a picked file that does not fit, with a clip in the form | the reason above the clip, which stays |
| sending or failed | as today |

The button to record keeps the class `.attach__zone`, which the present specs look for, and a file can
still be dropped on the panel.

`Sheet.vue` learns with one event that the panel is asking, recording or stopping. It then holds "Keep" and
counts the form as changed, so that "Cancel" asks. The recording goes on while this question is open.

While the form saves, the whole panel is disabled: a recording that starts then would be lost when the form
closes. The "asking" state has a "not now" of its own, because a phone may never answer.

`chooseAnother` keeps the file until another one is accepted.

### 8. ADR

ADR-0029 records that the app records voice itself and why the reasons of ADR-0009 no longer hold.
It keeps upload as an equal source, and video for the picker.

## Risks / Trade-offs

- [A call that the person does not answer ends the recording too] → accepted: the first part stays, and the
  note says that it stopped early.
- [A sound of the feed plays during a recording and is recorded] → the form does not stop it today;
  accepted, the person hears it.
- [An iPhone recording differs from the one of Chromium for `ffmpeg`] → the check on the phone goes to
  "ready" on `dev`.

## Migration Plan

`dev`, the check on the iPhone, then `main`. To go back, revert the commit; recordings that were kept
are normal files.
