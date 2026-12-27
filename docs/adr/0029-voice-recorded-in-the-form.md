# ADR-0029: a voice can be recorded in the word form

- Status: Accepted
- Date: 2026-12-27
- Refs: `openspec/specs/voice-recording/spec.md`; replaces the part "no in-browser recording" of ADR-0009;
  the pipeline of ADR-0009 and the waiting recordings of ADR-0027 do not change

## Context

ADR-0009 took only files, for three reasons: the microphone of an installed app on iOS was not reliable, each browser
gives another codec, and the wave would have to be made during the recording. It expected people to record in another app
first. On an iPhone the picker offers no sound recorder, so that way needs a second app and a saved file.

The reasons were tested on 2026-12-26 and 2026-12-27, on an iPhone with iOS 27.2, from the Home Screen:

- 3 minutes gave a file of 180.0 seconds and 4.1 MB, in AAC.
- A locked screen and a call that rings end the recording, and the first part plays.
- The server reads the MP4 and WebM files that a browser records in parts.
- The server still makes the wave from the file.

## Decision

- The word form records a voice. This is its first choice; the upload of a file stays next to it.
- A recording becomes a normal file. Nothing after the form knows how the file was made.
- The app ends a recording when the page is hidden or the phone takes the microphone away. It keeps the first part and
  says that it stopped early. It does not continue later.
- The limit is the audio limit of the person's plan. Without known limits the form offers the upload only.
- A video still comes from the picker, which opens the camera of the phone.

## Consequences

- The phone can ask for the microphone at each recording. The app cannot change this.
- On a computer, a recording ends when the person changes the tab.
- A recording that is not kept yet is lost when the system closes the app, like the text of the form.

## Alternatives rejected

- **Continue after an interruption** — the file would have a gap of unknown length.
- **Record a video in the app** — the camera of the phone is better, and the picker opens it already.
- **Save the recording before "Keep"** — a second store for drafts, for a case that also loses the text today.
