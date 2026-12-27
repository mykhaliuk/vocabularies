# Design

## Context

See `proposal.md` for the reason. The two screens call no API and hold no state, so the
removal touches no data. Three things depend on them:

- `shared/app-screens.ts` is the list of the screens behind sign-in. The service worker
  opens the app shell for each address in it when the server gives no answer, and
  `nuxt.config.js` gives each of them a `no-store` header. A unit test compares the list
  with the pages that carry `middleware: 'auth'`.
- `BottomNav.vue` cuts one list of four tabs in two halves, two on each side of the button
  for a new word.
- Four authed specs use `/saved` because it is the one screen behind sign-in that reads no
  data.

## Goals / Non-Goals

**Goals:**

- The navigation, the list of screens, the texts and the tests agree after the change.
- Each moved test still checks what it checked before.

**Non-Goals:**

- A new layout of the navigation. The pill, the sizes and the tokens stay.

## Decisions

### The navigation keeps its shape with one tab on each side

The feed stays on the left of the button and the profile on the right. The pill becomes
narrower by itself, because it sizes to its content. The two tabs are written as two links
and not as a list that is cut in halves: with one item on each side the cut has no purpose.

Alternative: put "My people" in a free place to keep four tabs. Rejected: the owner asked
for the removal and for no new function, and the screen is one tap from the profile.

### No redirect from `/discover` and `/saved`

The addresses fall to the not-found page, which leads back to the start. Nothing in the app
links to them after the change, and the installed app starts at the feed.

Alternative: redirect both to `/feed`. Rejected: a redirect is a rule that stays for ever
for two addresses that held nothing. If Discover returns with shared dictionaries, a
redirect to the feed would then be wrong and somebody must remember to remove it.

### The moved tests use the profile and "My people"

- `offline-launch.spec.ts` has three tests that open `/saved` with the server silent or the
  session gone. They check the app shell and the session, not the screen. They move to
  `/profile`: it is in the list of screens and it shows the navigation, which the tests
  look for. "My people" has no navigation at the bottom.
- `profile-screen.spec.ts` has one test that leaves the profile while a refused answer of
  `/api/me` is late, and expects the person to stay where they went. The test is deleted
  (decision of the owner, 2026-12-27). It needed a screen behind sign-in that reads no
  data, and `/saved` was the last one. A refused answer ends the session on the device, and
  each screen that stays reads data and goes to sign-in when it sees that. On "My people"
  the test failed 3 times in 16 runs. The guard in `useProfile.ts` that the test covered
  stays in the code. No end-to-end test can show it now: the person arrives at sign-in in
  both cases.
- `no-overflow.spec.ts` drops the two addresses from its list.
- The example in `e2e/authed/README.md` names a screen that stays.

## Risks / Trade-offs

- [A person with an old version of the app open on `/saved`] → After the update the screen
  gives the not-found page once. The way back to the start works. Only the owner uses the
  app now.
- [The branch of the voice recording changes the same files] → It does not: it changes the
  form of a word and the audio player. `docs/capability-graph.md` is generated on both
  branches; the later one generates it again after the rebase.
- [The service worker of an old version still treats `/saved` as a screen of the app] →
  It opens the app shell, and the app shows the not-found page. No data is involved.
