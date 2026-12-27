# Proposal: remove the Discover and Saved tabs

No ticket yet, and none is planned: the owner runs the small steps of the launch from
`tmp/launch-checklist.md`, without Linear issues.

## Why

Two of the four tabs of the app are empty. Discover and Saved came with the app shell (M14)
as placeholders, and nothing was built behind them since. They come from the first concept
of the product, a social network: Discover showed the words of other people, and Saved kept
a word of somebody else. Vocabu is now a private dictionary. A person has no words of other
people to find, and each word of their own is kept already.

The owner decided on 2026-12-27 to remove both tabs and not to invent a function to fill
them. The landing is open, so a new person can sign in today, and an empty tab tells that
person that the product is not finished.

## What Changes

- The navigation of the app holds the feed, the button for a new word and the profile.
- The Discover and Saved screens are removed. **BREAKING** for a saved address: `/discover`
  and `/saved` now give the not-found page.
- The texts of the two screens are removed in English, French and Ukrainian.
- The tests that used `/saved` as a screen without data move to a screen that stays.

## Non-goals

- No tab for "My people". The screen stays linked from the profile.
- No redirect from the removed addresses.
- No collections (M19), no search, no "loved" words. Each of them is a product decision of
  its own.
- No change to the landing, to the prototype or to the design system.
- No change to `ROADMAP.md`. The revision of the roadmap is a separate decision of the owner.

## Capabilities

### New Capabilities

- `app-navigation`: which destinations the navigation of the app offers to a signed-in
  person.

### Modified Capabilities

None. `offline-launch`, `screen-loading` and `profile-screen` name no removed screen in a
requirement or a scenario.

## Impact

- `components/app/BottomNav.vue`: two tabs go.
- `pages/discover.vue`, `pages/saved.vue`, `components/app/TabPlaceholder.vue`: deleted.
- `shared/app-screens.ts`: two addresses go. The list feeds the service worker and the cache
  headers in `nuxt.config.js`, and `tests/unit/app-screens.test.ts` compares it with the
  pages behind sign-in.
- `i18n/locales/{en,fr,uk}.json`: `app.nav.discover`, `app.nav.saved`, `app.discover`,
  `app.saved`.
- `e2e/authed/`: `offline-launch.spec.ts`, `profile-screen.spec.ts`, `no-overflow.spec.ts`,
  the example in `README.md`.
- `docs/capability-graph.md`: three lines leave the list of surfaces without API calls.
- No route of the server, no domain operation and no table changes.
