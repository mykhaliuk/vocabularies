No ticket yet. This is ROADMAP M20, rows 20.1a, 20.1, 20.3a and 20.3b of the
Linear document "Roadmap M17–M22", and row 18.f of M18.

## Why

The profile tab is a placeholder with one link. The settings that work today
are on `/me`: a page with no design, outside the app shell. The owner wants the
profile tab to be the place to manage the app and its settings. All later
configuration branches from it.

## What Changes

The profile tab shows, from top to bottom:

1. **Who you are.** Photo or first letter, name, email, and a quiet word count
   ("12 words"). The person changes the photo and the name here.
2. **Language.** English, French, Ukrainian.
3. **Theme.** System, light, dark. The code exists, but only the landing has a
   control for it.
4. **Sign out.**

`/me` is removed, with no redirect. The owner has no bookmark to it, and only
two links lead there: the placeholder on the profile tab, which this change
replaces, and "continue" on the page with the confirmation code. That link goes
to the feed, like every other sign-in.

The button that sends a test error goes too, with its route
`/api/dev/error`. It was there to check the Sentry setup once.

The theme control and the word count are proposals. The owner did not name
them.

### Without a network

| Part | What the person sees |
| --- | --- |
| Language, theme | They work. A language that is not on the phone yet cannot load; the screen says so. S1 puts all three on the phone |
| Name, photo | If they are on the screen, they stay. If not, a message and "try again" take their place, inside the screen |
| Name or photo change | It fails with a message, and the typed name stays |
| Word count | It is left out when it is not known. Never a false zero |
| Sign out | See the next section |
| A cold start | The offline page, as today, until S1 |

### Sign out without a network

Today it only looks complete. The app clears the data on the phone and opens
the landing, but the session cookie and the session on the server stay alive.
When the network returns, the app opens signed in again.

This change keeps that behaviour and moves the code to `useSignOut.ts`, where
S1 works on it. The owner must choose the target. The proposal: sign out on the
phone at once, remember it there, and end the session on the server before
anything else when the network returns. The alternative is to refuse, and to
say that sign-out needs a network.

### Differences from the prototype

- Settings are on the profile, not behind a gear.
- No sentence under the name (no field for it), and no "lately" list: the feed
  shows the same words.
- The shared top bar stays, not "my dictionary".

## Capabilities

### New Capabilities

- `profile-screen`: what a person can see and change on the profile tab, and
  what stays usable when the server gives no answer.

### Modified Capabilities

- `screen-loading`: the account settings screen becomes the profile tab, and a
  failed load no longer ends on the error page.

## Non-goals

- **The people row.** M18 adds it, with the screen behind it. An empty row now
  would lead nowhere.
- **The collections row.** M19.
- **A cold start without a network, and the sign-out fix above.** S1 (VKB-130).
- **Name, photo and count from the phone.** S2 (VKB-132).
- **Account deletion.** M22.
- **A page for test tools.** One can come when there is a tool to put on it.

## Impact

- New: `composables/useSignOut.ts`, `composables/useProfile.ts`, components
  under `components/profile/`, `countOwnEntries` in `server/domain/entries.ts`,
  `GET /api/entries/count`, authed e2e specs.
- Changed: `pages/profile.vue`, `server/utils/confirm-page.ts` (one link), the locale files, the
  specs that open `/me`, the capability graph, ROADMAP.md.
- Removed: `pages/me.vue`, `server/api/dev/error.get.ts` and its unit test.
- No migration, no new dependency.
- Not changed: `middleware/auth.ts`, `composables/useSession.ts`,
  `service-worker/`, `components/landing/Page.vue`, `pages/login.vue`. S1 owns
  them.
