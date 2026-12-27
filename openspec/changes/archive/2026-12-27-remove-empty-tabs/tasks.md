# Tasks

## 1. Navigation and screens

- [x] 1.1 Add `e2e/authed/app-navigation.spec.ts` for the three scenarios of the spec
      (three destinations and no other link, the current screen is marked, `/saved` and
      `/discover` give the not-found page). Verify that it fails before 1.2.
- [x] 1.2 Remove the Discover and Saved tabs from `components/app/BottomNav.vue` and the
      icons it no longer uses. Verify that the spec of 1.1 passes for the navigation.
- [x] 1.3 Delete `pages/discover.vue`, `pages/saved.vue` and
      `components/app/TabPlaceholder.vue`. Remove `/saved` and `/discover` from
      `shared/app-screens.ts`. Verify that `bun run test:unit` passes
      (`app-screens.test.ts`) and that the spec of 1.1 passes in full.
- [x] 1.4 Remove `app.nav.discover`, `app.nav.saved`, `app.discover` and `app.saved` from
      `i18n/locales/en.json`, `fr.json` and `uk.json`. Verify with `bun run i18n:check`.

## 2. Tests that named the removed screens

- [x] 2.1 Move the three tests of `e2e/authed/offline-launch.spec.ts` from `/saved` to
      `/profile`. Verify that the file passes.
- [x] 2.2 Delete the test "an answer that arrives after the person left does not move them"
      from `e2e/authed/profile-screen.spec.ts` (see `design.md`). Verify that the file
      passes.
- [x] 2.3 Remove the two addresses from `e2e/authed/no-overflow.spec.ts` and replace the
      example in `e2e/authed/README.md`. Verify that the spec passes.

## 3. Whole change

- [x] 3.1 Run `bun run graph:build` and verify that `bun run graph:check` passes.
- [x] 3.2 Open the feed and the profile on a phone-size screen in the light and the dark
      theme and look at the navigation. Verify with screenshots.
- [x] 3.3 Run the full set of checks of `.github/workflows/ci.yml` and report each one that
      this machine cannot run.

## Workflow follow-up

- Archive the change in the same branch, before the commit of the feature goes to `dev`.
- The owner rebases the branch on `dev` after the voice recording is on production.
