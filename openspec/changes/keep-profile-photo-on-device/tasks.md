## 1. Test first

- [ ] 1.1 `e2e/authed/profile-photo.spec.ts` with the service worker on: the second visit downloads nothing. See it fail on the present code

## 2. Keep the photo

- [ ] 2.1 `server/utils/auth.ts`: `avatarId` in `PublicUser`, from the key; a unit test for the id
- [ ] 2.2 `composables/useKeptPhoto.ts`: read, download, replace and delete the one kept photo; free the object URL when it is replaced or the screen closes
- [ ] 2.3 `composables/useProfile.ts`: use it for the view, for the upload and for a failed request; a 401 deletes it
- [ ] 2.4 `pages/profile.vue`, `components/profile/Identity.vue`: the photo while the name loads and when the request fails; an empty disc while a photo is on its way
- [ ] 2.5 `service-worker/sw.js`: delete the route for storage files

## 3. Tests and check

- [ ] 3.1 One test for each scenario in the spec, with the worker on where it matters
- [ ] 3.2 Audio, video and posters with the worker on: the same requests and playback as before the route was deleted
- [ ] 3.3 Break the code on purpose and see the tests fail
- [ ] 3.4 Screenshots: kept photo while loading and on a failed request, both themes
- [ ] 3.5 Independent review; the full `ci.yml` set with smoke and authed e2e
- [ ] 3.6 Archive the change
