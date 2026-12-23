## Why

When `/api/auth/callback?token=...` fails on the server, the Sentry event
carries the full magic-link token. A run of the built server with an
unreachable database shows it in five fields: `request.url`,
`request.query_string`, the `Referer` header, `contexts.nuxt.path` and
`transaction`. If the database was down, the token is still valid until it
expires, so a person who can read the event can sign in.

The browser uses the same scrub function. The confirmation page has the token
in its address and links to `/me`, so the browser sends that address as the
referrer. Presigned storage URLs also reach the browser breadcrumbs.

## What Changes

- The scrub function replaces the value of each secret query parameter with
  `[redacted]`, in each text field of an event.
- It also cleans `transaction`, the stack frame file names and
  `request.query_string`, which it did not read as URLs before.
- The parameter name and the other parameters stay, so an event is still
  useful for debugging.

The secret names are `token`, `pollKey`, `code` and the `X-Amz-*` signature,
credential and security token. The poll key and the confirmation code are sent
only in POST bodies today. The scrub function already removes the bodies.

## Capabilities

### New Capabilities

- `error-reporting`: what an error event may contain when it leaves the app.

### Modified Capabilities

None.

## Non-goals

- **Performance transactions and spans.** Tracing is off, and Sentry does not
  give them to `beforeSend`. A change that turns tracing on must scrub them.
- **Events that Sentry already has.** This change does not delete them.
- **The Vercel request log.** It is a different system.

## Impact

- `shared/sentry-scrub.ts` and a new unit test file.
- No API, database or copy change.
