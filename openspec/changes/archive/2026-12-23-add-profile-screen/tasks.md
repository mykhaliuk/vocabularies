## 1. Sign-out in one place (own commit, no behaviour change)

- [x] 1.1 `e2e/authed/sign-out.spec.ts`: pin today's behaviour; green before the move
- [x] 1.2 Move sign-out from `pages/me.vue` to `composables/useSignOut.ts`

## 2. Screen

- [x] 2.1 `composables/useProfile.ts`: identity, photo, name and photo changes; keeps the last good answer
- [x] 2.2 Components under `components/profile/` and `pages/profile.vue`, tokens only
- [x] 2.3 Copy in en, fr and uk

## 3. The end of `/me`

- [x] 3.1 Delete `pages/me.vue` and its unused copy; the "continue" link of the confirmation page goes to `/feed`
- [x] 3.2 Move the specs that open `/me` to `/profile`, with the offline language switch of S1 if it landed first; the same in `e2e/local/`, and correct the comments that name `/me`
- [x] 3.3 Delete the test error button; keep `/api/dev/error` and its unit test, with a `graph-allow-orphan` note

## 4. Tests and check

- [x] 4.1 `e2e/authed/profile-screen.spec.ts`: one test for each scenario in the spec; a lost network and a real 5xx are separate tests
- [x] 4.2 Screenshots at phone width: both themes, three languages, full, loading, failed request
- [x] 4.3 Regenerate the capability graph; correct ROADMAP.md (the settings move from M18 to M20; the people and collections rows come with M18 and M19)
- [x] 4.4 The full `ci.yml` set, with smoke and authed e2e
- [x] 4.5 Archive the change
