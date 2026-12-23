## 1. Test first

- [x] 1.1 `e2e/authed/profile-photo.spec.ts` with the service worker on: the second visit downloads nothing. See it fail on the present code

## 2. Keep the photo

- [x] 2.1 `server/utils/auth.ts`: `avatarId` in `PublicUser`, from the key; a unit test for the id
- [x] 2.2 `composables/useKeptPhoto.ts`: read, download, replace and delete the one kept photo; free the object URL when it is replaced or the screen closes
- [x] 2.3 `composables/useProfile.ts`: use it for the view, for the upload and for a failed request; a 401 deletes it
- [x] 2.4 `pages/profile.vue`, `components/profile/Identity.vue`: the photo while the name loads and when the request fails; an empty disc while a photo is on its way
- [x] 2.5 `service-worker/sw.js`: delete the route for storage files

## 3. Tests and check

- [x] 3.1 One test for each scenario in the spec, with the worker on where it matters
- [x] 3.2 Audio, video and posters with the worker on: the same requests and playback as before the route was deleted
- [x] 3.3 Break the code on purpose and see the tests fail
- [x] 3.4 Screenshots: kept photo while loading and on a failed request, both themes
- [x] 3.5 Independent review; the full `ci.yml` set with smoke and authed e2e
- [x] 3.6 Archive the change
