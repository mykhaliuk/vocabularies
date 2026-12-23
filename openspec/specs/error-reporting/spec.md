# error-reporting Specification

## Purpose
An error event helps to find a fault. It leaves the app for a third party, so
it carries no value that lets its reader act as the person.

## Requirements

### Requirement: An error event carries no secret from a URL

An error event from the server or from the browser MUST NOT contain the value
of a sign-in token, a poll key, a confirmation code or a storage signature that
was in a URL query. The other parts of the URL SHALL stay readable. A malformed
URL MUST NOT stop the event.

#### Scenario: The magic-link callback fails on the server

- **WHEN** a person opens a magic link and the database is unreachable
- **THEN** the error event is sent, it shows the callback path, and the token
  is in no part of it

#### Scenario: A page with a token in its address fails in the browser

- **WHEN** an error occurs in the browser after a navigation from or to an
  address that contains a token
- **THEN** the error event is sent, and the token is in no part of it

#### Scenario: The URL is malformed

- **WHEN** an error event contains a URL with an invalid percent escape
- **THEN** the event is still sent, and its secret values are removed
