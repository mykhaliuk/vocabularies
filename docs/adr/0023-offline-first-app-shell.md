# ADR-0023: offline-first, and the app opens from a cached shell

- Status: Accepted
- Date: 2026-12-23
- Refs: VKB-127, VKB-128, VKB-130, `docs/specs/2026-03-25-tech-stack-design.md`;
  amends ADR-0003, ADR-0006 and ADR-0008

## Context

The first design of the product said that the app "works without internet, syncs
when online". The roadmap then moved the local store out of v0, and the app got
a page that says "you're offline" instead.

An offline launch of the installed app is now worse than that page. The service
worker answers `/` with the cached landing. The session probe cannot get an
answer, so ADR-0008 sends the person to `/login`. The translations are not on
the device, so the sign-in form shows raw keys such as `login.brand`. This was
measured on production on 2026-12-23, in all three languages. The local server
hides it: it sends no `Cache-Control`, so the browser reuses its own copy, while
Vercel sends `max-age=0, must-revalidate`.

## Decision

Vocabu is an offline-first app. The app opens and works from data on the
device, and the network synchronises it. An "offline" page is not a final state
for a screen behind sign-in.

The owner accepted these product decisions (VKB-128) on 2026-12-23:

| Decision             | Answer                                   |
| -------------------- | ---------------------------------------- |
| D1 when              | Now, before M18                          |
| D2 history offline   | All the entries of the person            |
| D3 media offline     | The most recent N, and N can change      |
| D4 work not sent yet | A visible "waiting to send" mark         |
| D5 conflicts         | The last edit wins, for the whole entry  |
| D6 uploads on iOS    | They are sent only while the app is open |

The first step (VKB-130) makes the app open without a network:

- The build prerenders one empty page, `/app-shell`, with `ssr: false`. It holds
  no personal data. The service worker precaches it and returns it when the
  navigation to a screen behind sign-in fails or takes more than 3 seconds.
- With a network, these screens are still rendered on the server.
- The translations of all the languages are precached with the app.
- The device remembers what the server last said about the session: confirmed,
  signed out, or nothing. An unanswered probe opens the app, and it opens
  `/login` only after a sign-out or a 401. The record grants nothing: the server
  still authorises each request.
- When a session ends, the saved answers go, and the private screens of the other
  tabs close. The browser must not keep the HTML of these screens (`no-store`).
- A magic link sets a short cookie that scripts can read, without an identity. The
  device learns from it that the session is new.
- Sign-out works without a network. The device signs out at once, and it ends the
  session on the server before anything else when the network returns.

## Consequences

- ADR-0003 changes: a failed navigation to a screen of the app opens the app. The
  inline offline page stays for all other addresses. The rendered HTML of these
  screens is still not cached. The worker already keeps the answers of the API for
  one hour; the local store of VKB-132 will replace that in its own ADR.
- ADR-0006 changes: on a network that gives no answer in 3 seconds, the launch at
  `/` uses the cached English landing, so the entry redirect does not run.
- ADR-0008 changes: `unknown` leads to `/login` only after a recorded sign-out or 401. The launch from `/` also goes there when the device knows nothing.
- A person whose session expired sees the empty app for a moment before the
  sign-in screen.
- A person with a confirmed session no longer waits for the probe at launch.
- An old copy of the app can run against a newer server until the person accepts
  the update. API changes must stay compatible with the previous client.
- Each address in the precache must exist on Vercel. One 404 stops the
  installation of the whole worker, so the build output needs a check.
- Until VKB-132 lands, the feed offline shows the words only if the one-hour cache
  of the API still has them.

## Alternatives rejected

- **`ssr: false` for all the screens behind sign-in** — one rendering model, but
  each reload and direct link loses its first paint with content.
- **Nuxt's own `/200.html` as the shell** — Workbox precaches it as `/200`, which
  answers 404. The worker did not install in the trial.
- **Cache the rendered HTML of `/feed`** — it would put personal data in a cache
  that sign-out does not control, and it would show old markup after a release.
- **A readable session cookie** — it would tell the client who is signed in, but
  it weakens the `httpOnly` cookie for a hint that needs no authority.
- **A runtime cache for the translations** — it holds only the languages that
  the person already used on this device.
