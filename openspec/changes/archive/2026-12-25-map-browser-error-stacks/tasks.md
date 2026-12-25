## 1. Build

- [x] 1.1 Make browser source maps in a build that has the Sentry token, and delete them after the upload
- [x] 1.2 Confirm on a Vercel build: every file in `_nuxt` has a debug id, and the output holds no browser map
- [x] 1.3 Confirm that a build without the token makes no browser map

## 2. Proof

- [x] 2.1 Catch a real browser event and a real server event from a built app, and read both back to the source file with the maps of the same build
