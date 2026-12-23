## Order of work with S1

S1 is the change `open-app-offline`. It also changes sign-out and `/me`.

1. Sign-out moves to `composables/useSignOut.ts` with the same behaviour, as
   its own commit. S1 rebases on it and removes its `vocabu-had-session` flag
   there.
2. The S1 session confirmed this split on 2026-12-23. Either change can land
   first after the extraction.
3. S1 task 3.1 (a load with no answer) moves to this change, on `/profile`.
4. `/me` does not exist after this change, so S1 needs no rule for it in its
   list of offline screens.
5. S1 gives `useSession.ts` a function for "this device is signed out". On a
   401, `useProfile()` calls it before `/login`. Until it exists, a 401 only
   goes to `/login`.
6. This change owns the `screen-loading` delta. A full load that the server does
   not answer in time belongs to the `offline-launch` spec of S1.

## Decisions

### Two requests

`GET /api/me` gives the name, the email and `hasAvatar`. The service worker
never caches it, and this change keeps that rule. `GET /api/entries/count`
gives the word count. Its failure hides only the count.

Rejected: one route with everything. Outside `/api/me` it would put the name
and email in the one-hour API cache. Inside, it would add a count query to the
request that every guarded navigation makes.

The count includes all entries of the owner, also those with media in process.
`entries_owner_created_idx` covers it.

### One composable owns the data

`useProfile()` holds the identity, the photo URL and the count, and it does the
name and photo changes. No component calls the network, so S2 replaces the
inside of one file. It keeps the last good answer in its own ref, because a
failed refresh of `useFetch` resets `data`.

It keeps nothing after the person leaves the tab. An installed app signs in
without a page load, so data in memory could reach the next account. The cost
is a short loading state each time the tab opens, for the identity block only.

### Controls in place, no sub-screens

Three languages and three themes fit on one screen as groups of buttons. A
screen for each would add a tap and a load. The people and collections rows
will be links, because they have content of their own.

### `/me` is deleted, not redirected

A redirect would serve only old bookmarks, and there are none: the owner is the
only user. A redirect with no visitors is code that nobody can explain later.

### The test error route is deleted with its button

The button is the only caller of `/api/dev/error`. The route has a production
guard and a unit test for that guard, and both exist only because the route
does.

### A lost network and a server error look the same to the person

`useFetch` gives status 500 for both; only `error.cause` tells them apart. The
screen needs no difference: both keep the settings usable and offer to try
again. The tests cover both.

## Risks

- `useTheme` keeps its state per component. Only one control is on the screen,
  so two controls cannot disagree.
- The word count can be up to one hour old on a slow or absent network, because
  the worker caches it. Sign-out clears that cache.
