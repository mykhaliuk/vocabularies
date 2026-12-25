No ticket: item 6.26 of the launch checklist.

## Why

On a network where the server gives no answer, a new day for a word is not saved, and the person sees
no error: after 45 seconds there was none. Every later pick on that screen waits for the first one.
The form for the other fields has a limit of 15 seconds, the day has none.

## What Changes

- A save of the day that gets no answer in 15 seconds ends with the error that a refused day has.
- The next pick is sent.

## Capabilities

### New Capabilities

- `word-date`: how the day of a saved word is corrected, and what the person learns when it fails.

### Modified Capabilities

None.

## Non-goals

- Correcting the day without a network (VKB-136, postponed).
- Finding out whether a save without an answer reached the server. It can have been stored, also after the next one; the
  screen shows what the server has when the word is read again.

## Impact

`pages/entries/[id].vue` and its e2e test. No change of the server or of the texts.
