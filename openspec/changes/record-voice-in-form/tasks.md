# Tasks

## 1. Measure on the iPhone

- [x] 1.1 Add the meter and the early end on a hidden page and a muted track to `/dev/recorder-spike` (design 4, 5); in Chromium with its fake microphone the level moves, and a hidden page ends the recording
- [x] 1.2 The owner opens it from the Home Screen on `dev`: 3 minutes with the meter, a locked screen, a call. Write the numbers into the table of `design.md`, and change design 4 and 5 if they do not hold

## 2. Move that changes no behaviour

- [x] 2.1 Move the row of the player (button, wave, time) from `AudioPlayer.vue` to `components/feed/AudioRow.vue`, in a commit of its own (design 6); `media-ready`, `playback-retry`, `playback-cache` and `waveform` e2e specs stay green without a change, and screenshots of the feed and the word before and after are equal in both themes

## 3. The recorder

- [x] 3.1 Write `composables/useVoiceRecorder.ts` with one release of all devices, the type without its codec, and the screen lock before the microphone (design 1, 2); unit tests with a fake recorder and stream: a normal recording gives a file of a roster type, a refusal, a file with only a header is `empty`, `error` without `stop`, `error` and `stop` give one clip, `stopping` lasts until a late `stop`, a `stop` that never comes gives the clip after 3 seconds and one that comes later leaves a new recording alone, a `stop` after a discard gives no file
- [x] 3.2 Give each start its number (design 1); unit tests: a stream and a screen lock of an older start are released while a newer one asks
- [x] 3.3 End at the limit and end early (design 3, 4); unit tests: the limit, a hidden page, a muted and an ended track give a clip with `isCutShort` as the design says, a page that is hidden while the phone asks starts nothing, an early mute that passes and one that stays
- [x] 3.4 Add the levels (design 5); unit test: an `AudioContext` that throws or stays suspended does not stop the recording and gives a flat wave

## 4. The form

- [x] 4.1 Prepare the authed suite: the two flags for a fake microphone next to `HERMETIC_LAUNCH_ARGS`, and one helper that refuses the microphone, removes `MediaRecorder`, hides the page and holds the tracks; the whole suite stays green
- [x] 4.2 Draw the states of design 7 in `MediaAttach.vue` and `RecordedClip.vue` with the text in three languages, after the mock-up; `i18n:check` and `ds:check` pass; e2e: record, stop, play, record again, remove, refuse and try again, a refused second try leaves the first clip, the form of a plan without videos, and the upload only when the browser cannot record
- [x] 4.3 Hold "Keep", ask on "Cancel", and reset the panel when the form closes (design 1, 7); e2e: "Keep" is not available during a recording, "Cancel" with a confirmation ends the track and the next opening shows the first state, "keep editing" lets it run, a sound that plays ends with the form
- [x] 4.4 Open the choice behind "Replace" with a way back, and keep the file until another one is accepted; e2e: the clip of the word stays after the way back, a recording is still there after a failed send and a closed picker, and after a picked file that is too large
- [x] 4.5 E2e of the whole way, in a spec that `OFFLINE_SPEC` matches: a recording without a network is in the feed, is sent when the network returns and becomes ready on the local MinIO; a word that exists gets a recording, and without a network the form keeps it; a hidden page gives the note and a clip that plays

## 5. Records

- [x] 5.1 Write ADR-0029, point to it from ADR-0009, and change `ROADMAP.md` and `docs/GLOSSARY.md`; the index `docs/adr/README.md` lists it
- [x] 5.2 Delete `pages/dev/recorder-spike.vue` and `public/recorder-spike.webmanifest`, and regenerate the capability graph; `graph:check` passes and `git grep recorder-spike` finds only this change

## 6. Whole

- [x] 6.1 Look at each state in both themes and three languages at 390 px and 320 px, with screenshots
- [x] 6.2 Run every check of `ci.yml` with the whole authed suite; review with the part "What to remove" and a separate review of the tests, and repeat after each round of corrections
- [ ] 6.3 The owner checks the form on the iPhone on `dev`, from the Home Screen: a recording becomes ready and plays at a normal volume, its duration is right, record again, refuse and try again, a locked screen and a call give the note and the first part, which plays, the sign of the microphone goes off after "Cancel", a recording without a network is sent later

## Workflow follow-up

- Archive the change in the same branch after 6.3.
- The owner pushes to `main`.
