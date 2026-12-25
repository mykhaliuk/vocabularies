## ADDED Requirements

### Requirement: A failure that the server catches is reported with its reason

The server SHALL report a failed sign-in by link, a confirmation code that was
not made, a media queue that is down or not configured, and an answer 500 or
503 that replaces a caught error of the storage or of the sign-in. The report SHALL hold the original error. The
answer to the client MUST NOT hold it.

#### Scenario: The sign-in link fails

- **WHEN** a person opens a valid sign-in link and the session cannot be made
- **THEN** the person returns to the sign-in page, and the original error is
  reported

#### Scenario: The storage does not answer

- **WHEN** an upload is confirmed and the storage fails
- **THEN** the client gets 503 with a general text, and the report holds the
  error of the storage

#### Scenario: The media queue does not take a job

- **WHEN** a recording is uploaded and the queue is down or not configured
- **THEN** the failure is reported before the server processes the recording
  itself

### Requirement: A report holds no value of a database query

An error report MUST NOT contain the values that the app sent with a database
query, also when a value looks like a line of a stack. Such a value MUST NOT
stop the report. The text of the query without its values SHALL stay.

#### Scenario: A query with a word fails

- **WHEN** the database refuses to save a word
- **THEN** the report shows the query, and the word, the note and the email
  address are in no part of it
