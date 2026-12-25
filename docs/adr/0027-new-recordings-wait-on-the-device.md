# ADR-0027: new recordings wait on the device until the server has them

- Status: Accepted
- Date: 2026-12-25
- Refs: VKB-127, VKB-135, `openspec/specs/recordings-waiting-to-send/spec.md`; extends ADR-0026 to recordings;
  differs from ADR-0025, which stays as it is; the pipeline of ADR-0009 does not change

## Context

ADR-0026 lets a new word wait on the device, as text. Its recording is larger, up to 250 MB, and more
private: the voice and the face of a relative, often a child. ADR-0025 keeps copies of recordings, at most 50 MB, and removes them
with the session, because the server has the originals. For a new recording the device has the only one.

## Decision

- The original file of a new recording is stored on the device together with its word, and is sent after it.
- The **device chooses the id** of the recording. The server binds it to its word at once, not when it is ready as a
  replacement (ADR-0009), and a recording that waited never replaces one that the word has.
- Files that the server does not have take at most **500 MB** in total.
- **Until the server has the file**, the rules of ADR-0026 apply: only the person's own deletion or a
  sign-out that they confirmed deletes it. The end of a session hides it.
- **After that** the file is a copy. It serves to play the recording until it is processed, and it goes with the session, as
  in ADR-0025.
- When space is short, the copies of ADR-0025 go first.

## Consequences

- A recording is safe before any answer of the server, and its author can play it at once.
- A recording can stay on the device after its session ended, not encrypted, until its author signs in again. The app shows it
  to nobody else.
- Another device shows a new word without its recording, or with "processing", until the upload ends.
- A removal of a recording that the server does not know yet stays on the device after a sign-out, without content.
- An upload needs the open app, and it starts from the beginning after an interruption.

## Alternatives rejected

- **The 50 MB of ADR-0025** — one video of 20 seconds in 4K has about 135 MB.
- **No limit** — the browser can then remove all the data of the site, the words too.
- **Erase the waiting recordings with the session** — an expired session would delete the only copy.
- **Encrypt them** — the key would have to be on the same device.
- **Uploads in parts** — they would survive an interruption, but need a second way through the storage, for a
  case that the measured sizes do not force yet.
