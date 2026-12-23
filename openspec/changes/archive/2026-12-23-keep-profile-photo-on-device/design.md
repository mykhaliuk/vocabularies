## Context

Measured on 2026-12-23 with the worker on, against local storage: each visit
makes one `GET /api/me`, one `GET /api/me/avatar-url` and one download. The
cache `vocabu-avatars` has no entry after three visits.

An avatar key is `avatars/<user>/<random id>.<ext>`. A new upload always gets a
new key, so the random part names one version of one photo.

## Decisions

### The page keeps the photo, not the worker

`useKeptPhoto` stores the image in the Cache API, in the existing cache
`vocabu-avatars`, under a stable address made from `avatarId`. It shows the
image from a local object URL.

Rejected:

- **The worker matches the address without its signature.** The page would
  still ask for a signed address before each view, so the photo would wait for
  two requests and would not show without a network.
- **A same-origin route that sends the image.** It moves the bytes through a
  server function, and `/api/me*` is never cached by rule.

It also works when no worker controls the page, for example on a first visit.

### `avatarId` in `PublicUser`

The random part of the key, or `null`. `hasAvatar` stays, because an installed
app with an older bundle reads it.

### When the photo shows

| Known on the device | The screen shows |
| --- | --- |
| The answer of `/api/me`, and the kept photo has its `avatarId` | The kept photo, no request |
| The answer of `/api/me`, and the ids differ | The new photo after one download; the old one is deleted |
| No answer yet, and the shell already holds this person's `avatarId` | The kept photo, if the ids match |
| No `avatarId` is known, also after a failed request | No photo: the device cannot tell whose it is |

The shell loads `/api/me` for the entitlements (`me:entitlements`), so a tap on
the tab usually has the id before its own request answers. The photo is then on
the screen at once, next to the loading text for the name.

While a photo is on its way, the disc is empty. The first letter shows only when
there is no photo or when it does not load.

### One photo at a time

The cache holds one entry. A write deletes the others, so it cannot grow. If the
storage is full or not available, the photo still shows for that visit.

### After an upload

The chosen file goes into the cache under the new `avatarId`. No download
follows. If the person signs out before the upload is confirmed, nothing is kept.

### Removal

Sign-out deletes the cache today. A 401 on the profile now does the same, with
the helper that sign-out uses. S1 brings one function for all 401 paths.

### The worker route goes

The route matches each `GET` to storage. It stores only answers with status 200,
and images, audio and video from another origin have status 0 for the worker. So
it stores nothing today. With the CORS request of this change it would start to
store a second copy of the photo under each signed address. Without the route,
these requests go to the network without the worker. Media behaves as before.

## Risks

- The download now needs CORS for `GET` on the media bucket.
  `scripts/r2-cors-set.js` allows it for the app's address on dev and
  production. A CORS failure shows the first letter, so the owner must see the
  photo on dev before the release.
- iOS can delete the storage of an app that is not used for a long time. Then
  the photo downloads once more.
- Local MinIO allows browser requests from port 3000 only. The e2e test passes
  the request through and adds the header, as the upload test does.
