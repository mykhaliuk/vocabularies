# media-upload Specification

## Purpose
A media file goes from the browser to the originals bucket, and a confirm
request then starts its processing. Each original is written once.

## Requirements

### Requirement: A retry never overwrites a stored original

When an upload fails after the original is stored, a retry with the same file
SHALL finish the upload with the stored original. The retry MUST NOT need
permission to overwrite it. A different file SHALL go to a new key.

#### Scenario: The confirm request fails

- **WHEN** the original is stored, the confirm request fails, and the person
  retries
- **THEN** only the confirm request is sent again, and the word is kept

#### Scenario: The answer to the upload is lost

- **WHEN** the original is stored, its answer does not reach the browser, and
  the bucket refuses the retry because the original is locked
- **THEN** the confirm request is sent for the stored original, and the word
  is kept

#### Scenario: The person picks another file after a failed confirm

- **WHEN** the confirm request fails and the person picks a different file
- **THEN** the new file is sent to a new key, and that key is confirmed
