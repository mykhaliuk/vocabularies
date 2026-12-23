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
| A 401 from the probe or from any request of the app       | `out`     |
| The person signs out                                      | `leaving` |
| The server accepts the sign-out                           | `out`     |
| The person asks for a new magic link                      | absent    |

The last row matters on a slow network. The link ends in a redirect to `/feed`,
and the worker can answer that with the shell. An old `out` would then send a
person who just signed in back to the form.

`leaving` wins over all other events. Only an accepted sign-out ends it.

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
so it cannot prevent this.

If a link signs the person in while the value is still `leaving`, the app ends
that new session too. The person must sign in again. This is the safe side.
