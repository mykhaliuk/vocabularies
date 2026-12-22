## Why

The app stores each original once, in R2, and R2 has no versions and no undo.
A bucket lock on the originals bucket prevents a delete or an overwrite. It
costs nothing and needs no job.

One path in the app overwrites an original. When the upload succeeds and the
confirm request fails, the next Keep sends the same file to the same key. With
a lock, R2 answers 409 to that request, and each later retry fails the same
way.

## What Changes

- A retry after a failed confirm goes straight to the confirm request.
- A retry that finds the original already in the bucket (409
  `ObjectLockedByBucketPolicy`) continues to the confirm request. This occurs
  when the first upload was stored but its answer was lost.

## Capabilities

### New Capabilities

- `media-upload`: how a retry continues an upload that did not finish.

### Modified Capabilities

None.

## Non-goals

- **A second copy of the originals.** ADR-0009 records why not now.
- **A lock on the media bucket.** The worker overwrites `manifest.json` there.

## Impact

- `composables/useMediaUpload.ts` and its unit tests.
- ADR-0009 and the release runbook. The owner adds the lock rule.
- No server, API, database or copy change.
