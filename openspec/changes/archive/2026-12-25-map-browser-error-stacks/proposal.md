## Why

Sentry shows a browser error from production as a position in a compressed
file, for example `entry.js:1:48213`. Nobody can find the fault from that. The
build uploads the browser files with their debug ids, but Nuxt makes no source
maps for the browser by default, so Sentry has nothing to read the position
with. The server maps are made and uploaded, and stay as they are.

## What Changes

- A build that uploads to Sentry makes source maps for the browser files.
- The last step of the build deletes the maps from the Vercel output, also when
  the upload failed, so the site does not serve them.
- A build without the Sentry token makes no browser maps, as today.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `error-reporting`: a browser error in production names the source file and
  the line.

## Impact

`nuxt.config.js` only. No change in the browser files, the service worker, the
API or the database. The build does a little more work.

Not in this change: maps for the dev site, which has no Sentry token, and the
server errors that are only logged.
