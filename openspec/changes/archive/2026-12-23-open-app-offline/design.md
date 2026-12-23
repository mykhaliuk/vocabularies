ADR-0023 holds the decision and the rejected alternatives. This file holds what
a trial build on 2026-12-23 showed (Nuxt 4.7.1, i18n 10.8.0), what the audit of
the plan found, and the rules that follow.

## Measured

- `/app-shell` with `{ ssr: false, prerender: true }` gives an HTML file with
  `serverRendered: false` and no `path`, so the router starts at the address in
  the address bar. Served without a network at `/feed`, `/saved` and
  `/entries/:id`, it opened the correct screen in the correct language.
- With the Vercel preset, the translations are served by a function and are not
  files. `i18n.experimental.prerenderMessages: true` makes them files. The Node
  preset makes them files without the option, so a local test proves nothing
  here.
- With both changes, all 72 precache addresses exist in the Vercel output.

## The worker

The list of screens is explicit: `/feed`, `/entries/:id`, `/saved`, `/discover`,
`/profile`, `/login`. All other navigations keep today's rule.

A listed navigation races the network against 3 seconds. The shell wins on a
timeout or a network error. An HTTP answer, a 5xx or a redirect included, is
returned as it is. The request that lost is not aborted, and its rejection is
caught. `/` gets the same limit and keeps the cached landing as its fallback.

`/api/auth/callback` gets its own `NetworkOnly` route, registered before the
`/api/` route: no limit, no cache, no shell. Its first GET consumes the link.

The data of a prerendered page stays inside its HTML (`payloadExtraction:
false`). As a separate file, with the build in its query, it is not in the
precache, and Nuxt waits for it before it starts. On a network that accepts
requests and never answers, the launch then stayed on the landing for ever.

The glob for the translations is `_i18n/**/*.json`, not `**/*.json`.
`/app-shell` carries `noindex`.

## What the device remembers

`localStorage` key `vocabu-session`. It holds no identity.

| Value     | Meaning                                                    |
| --------- | ---------------------------------------------------------- |
| `in`      | The server confirmed a session                             |
| `out`     | The server refused with a 401, or it accepted the sign-out |
| `leaving` | The person signed out, and the server does not know yet    |
| absent    | Nothing is known, or storage is not available              |

| Event                                                     | New value |
| --------------------------------------------------------- | --------- |
| The probe answers `session`                               | `in`      |
| The server confirms the session while it renders a screen | `in`      |
| The confirmation code signs the person in                 | `in`      |
| A page starts after a magic link signed the person in     | `in`      |
| A 401 from the probe or from any request of the app       | `out`     |
| The person signs out                                      | `leaving` |
| The server accepts the sign-out                           | `out`     |

The answer to a magic link sets a cookie, `vocabu-new-session`, that scripts can
read. It lives 5 minutes and holds no identity. The first page that sees it
deletes it, writes `in` and deletes the saved answers. Without it, a link on a
slow network could end in the shell, and an old `out` would send a person who
just signed in back to the form. It also covers a link that was requested on
another device, which the browser that opens it cannot know in another way.

`leaving` wins over all other events except a new session. An accepted sign-out
ends it. A new session replaced the cookie of the old one, so the waiting
sign-out could only end the new one.

## Who goes where

| Value     | Probe     | Launch from `/` | A screen of the app |
| --------- | --------- | --------------- | ------------------- |
| `in`      | no wait   | the feed        | opens at once       |
| any       | `session` | the feed        | opens               |
| any       | `none`    | sign-in         | sign-in             |
| `out`     | `unknown` | sign-in         | sign-in             |
| absent    | `unknown` | sign-in         | opens, as today     |
| `leaving` | not sent  | sign-in         | sign-in             |

With `in`, the middleware opens the screen and probes in the background, so no
launch waits for the probe twice (ADR-0008). The answer of a background probe:

- counts only if the value did not change after the probe started, in any tab;
- redirects only if the current screen is still behind sign-in, and only after
  a navigation in progress ends;
- never sets the hint of `markSignedOutHandoff()`.

The server leg of the middleware does not change.

## Signed out means clean

One function in `composables/useSession.ts` records the end of a session and
deletes the saved API answers and the kept photo. Without it, the next person in
the same browser could see an old answer.

`plugins/session.client.ts` watches `window.fetch` and calls that function for a
401 from any `/api/` address outside `/api/auth/`, before the caller gets the
answer. One place cannot forget a request, and five screens could. It wraps
`window.fetch` because Nuxt 4.7 imports `$fetch` into each module: a replaced
global has no effect. The plugin never navigates. The compose sheet keeps the
text of the person on the screen after a 401, as today.

"Late" is decided by a counter of changes and not by the value: `in`, `out`,
`in` reads as no change. Each request notes the counter when it starts.

The first confirmation after any other value deletes the saved answers again. An
answer that was travelling during the sign-out can enter the cache after it.

## Sign-out without a network

`leaving` is written before the request, and the screen waits at most 3 seconds
for the server. The app sends the sign-out again when
it starts, on the `online` event, and before it asks for a magic link. Until the
server accepts it, the app sends no other request that needs a session.

A reload of a screen with a network, in the state `leaving`, is rendered by the
server with the old cookie. The client then signs out and goes to `/login`. The
person can see the screen for a moment. The worker cannot read `localStorage`,
so it cannot prevent this. The page notes `leaving` before it sends the sign-out:
the server can accept it while the page still loads.

The server answers a sign-out with an error when it could not delete the
session. Before, it answered "ok", and the app would have stopped trying.

## Pages that already exist

A sign-out in one tab closes the private screens of the other tabs and clears
their memory. A new session is written as `out` and then `in`, so a tab of the
last person closes too. A sign-out also deletes the cookie of a new session: the
page with the confirmation code never starts the app, and the cookie it leaves
would undo the sign-out. The server sends `private, no-store` with each screen behind
sign-in, so Back cannot show the HTML of the last person. A page that the browser
restores from memory checks the value again.
