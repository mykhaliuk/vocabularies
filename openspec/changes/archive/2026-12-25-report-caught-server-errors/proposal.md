## Why

Sentry gets only the errors that leave a request handler. The server catches
some failures and answers in a friendly way, and then nobody hears of them: a
sign-in link that fails, a confirmation code that is not made, a media queue
that is down. Others arrive without their reason: Sentry shows `storage
unavailable`, not what the storage answered. The reason is only in the function
logs, and Vercel keeps those for about one hour.

The text of a database error also holds the values of the query: words, email
addresses, network addresses. It can reach Sentry today with any uncaught
database error.

## What Changes

- The server reports a failed sign-in by link, a confirmation code that was not
  made, a media job that the queue did not take, and a missing queue
  configuration outside the local stage.
- An answer 500 or 503 that replaces a caught error carries that error as its
  cause, so the report shows both. The answer to the client stays the same.
- The values that the app sends with a database query are removed from every
  report, from the text of the error and from its stack. Console
  breadcrumbs keep their text and lose the raw arguments, which can hold the
  same values.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `error-reporting`: caught server failures are reported with their reason, and
  no report holds the values of a database query.

## Impact

`server/api/auth`, `server/api/me`, `server/api/media`, `server/domain`,
`server/utils`, `shared/sentry-scrub.ts`, `sentry.server.config.js`. No change in the API answers, the
database or the client screens.

Not in this change: the cleanup of expired rows, the optional parts of media
processing, the health check, and a media job that the server refuses because
of a wrong queue signature. They stay in the logs.
