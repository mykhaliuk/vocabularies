## 1. Upload

- [x] 1.1 `composables/useMediaUpload.ts`: remember that the slot's bytes are stored, and skip the PUT on a retry
- [x] 1.2 Treat 409 `ObjectLockedByBucketPolicy` as stored bytes and continue to confirm

## 2. Tests

- [x] 2.1 `tests/unit/media-upload.test.ts`: a retry after a failed confirm sends no PUT; a locked key continues to confirm; a new file after a failed confirm is sent to a new slot
- [x] 2.2 Run the new retry tests against the old code and see them fail

## 3. Documents

- [x] 3.1 ADR-0009: record the lock and its limits
- [x] 3.2 `docs/runbooks/release.md`: how to add the lock and how to erase one original
