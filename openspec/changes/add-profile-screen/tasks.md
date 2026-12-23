## 1. Sign-out in one place (own commit, no behaviour change)

- [x] 1.1 `e2e/authed/sign-out.spec.ts`: pin today's behaviour; green before the move
- [x] 1.2 Move sign-out from `pages/me.vue` to `composables/useSignOut.ts`

## 2. Server

- [ ] 2.1 `countOwnEntries` in `server/domain/entries.ts` and `GET /api/entries/count`

## 3. Screen

- [ ] 3.1 `composables/useProfile.ts`: identity, photo, count, name and photo changes; keeps the last good answer
- [ ] 3.2 Components under `components/profile/` and `pages/profile.vue`, tokens only
- [ ] 3.3 Copy in en, fr and uk, with the three Ukrainian plural forms and a unit test for them (1, 2, 5, 11, 21)

## 4. The end of `/me`

- [ ] 4.1 `pages/me.vue` redirects to `/profile`; remove its unused copy and the debug button; if S1 landed first, add `/me` to the screens in `service-worker/sw.js` in the same commit
- [ ] 4.2 Move the specs that open `/me` to `/profile`, with the offline language switch of S1 if it landed first

## 5. Tests and check

- [ ] 5.1 `e2e/authed/profile-screen.spec.ts`: one test for each scenario in the spec; a lost network and a real 5xx are separate tests
- [ ] 5.2 Screenshots at phone width: both themes, three languages, full, loading, failed request
- [ ] 5.3 Regenerate the capability graph; correct ROADMAP.md (M18 loses settings-lite, M20 keeps the people and collections rows)
- [ ] 5.4 The full `ci.yml` set, with smoke and authed e2e
- [ ] 5.5 Archive the change
