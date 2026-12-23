## 1. Scrub

- [x] 1.1 `shared/sentry-scrub.ts`: replace the value of each secret query parameter in all scrubbed text
- [x] 1.2 Clean `transaction`, the stack frame file names and each form of `request.query_string`

## 2. Tests

- [x] 2.1 `tests/unit/sentry-scrub.test.ts`: the server callback event, the browser event, and how a secret name is found
- [x] 2.2 Run the new tests against the old code and see the leak tests fail

## 3. Check on the built app

- [x] 3.1 Server: a failed callback sends an event with no token
- [x] 3.2 Browser: an error on a page with a token in its address sends an event with no token
