## 1. The shell and the texts on the device

- [ ] 1.1 `nuxt.config.js`: route rule `/app-shell` with `{ ssr: false, prerender: true }` and `noindex`, the same path in `nitro.prerender.routes`, `i18n.experimental.prerenderMessages: true`, and `_i18n/**/*.json` in `globPatterns`
- [ ] 1.2 `scripts/`: a check of the built `sw.js`. An address passes only as the exact file or as `<address>/index.html`, never as `<address>.html`. It also requires `/app-shell` and the three translation files. Run it in `vercel-build` after `nuxt build`, and in the CI smoke job after the Playwright step, which makes the build. CI builds only the Node preset, so the deploy is the gate for Vercel
- [ ] 1.3 `service-worker/sw.js`: a `NetworkOnly` route for `/api/auth/callback` before the `/api/` route; the list of screens; the 3-second race with the shell as the fallback; the same limit on `/`

## 2. The session on the device

- [ ] 2.1 `composables/useSession.ts`: read and write `vocabu-session`, safe when storage throws; the rules for late answers; one function that ends the session on the device and deletes the saved answers
- [ ] 2.2 `middleware/auth.ts`: the table "Who goes where". The server leg reports a confirmed session, so the first hydration writes `in`
- [ ] 2.3 `components/landing/Page.vue` and `pages/login.vue`: the same table for the launch and for the guard of `/login`
- [ ] 2.4 Write `in` after the confirmation code; remove the value when the person asks for a new link
- [ ] 2.5 Call the function of 2.1 on each 401: `pages/feed.vue`, `pages/entries/[id].vue`, `components/compose/Sheet.vue`, `components/compose/SpeakerChips.vue`, `composables/useMediaUpload.ts`

## 3. Sign-out

- [ ] 3.1 Start from `cd5ddc1` (`composables/useSignOut.ts`). Write `leaving` before the request, `out` after the server accepts it
- [ ] 3.2 Send a waiting sign-out at the start of the app, on `online`, and before a request for a magic link; hold other requests that need a session until then

## 4. Tests

- [ ] 4.1 `e2e/authed/`: a way to delay and stop the server that the worker also sees, for example a proxy. `page.route` does not see requests of the worker
- [ ] 4.2 Sign in, wait until the worker controls the page, stop the server, launch `/` as an installed app. Expect `/feed`, the navigation of the app and no raw key. Do not assert on words: the one-hour API cache can supply them
- [ ] 4.3 A reload of `/feed`, of a word and of `/login`; a launch after sign-out; a launch after a 401
- [ ] 4.4 A slow callback and a slow `/feed` after an earlier sign-out end in the app. The API cache holds no entry of the callback
- [ ] 4.5 Person A, then person B in one browser, then no network: no word of A
- [ ] 4.6 Sign-out without a network, then a launch with a network: sign-in opens, and the old cookie gets a 401
- [ ] 4.7 A first language switch offline, on `/me` or on `/profile`, whichever exists
- [ ] 4.8 The tests assert that the worker supplies the translations. The local server hides the defect, so prove that each spec fails without its part of the change
- [ ] 4.9 Unit tests for the session table, for late answers and for the precache check, with `/200` as a failing case
- [ ] 4.10 `e2e/local/poll-entry.client.mjs`: clear `vocabu-session` where the test needs a slow first probe

## 5. Verification

- [ ] 5.1 The full set of `ci.yml`. The authed suite runs only by hand: start it for the branch
- [ ] 5.2 A build with the Vercel preset passes the precache check
- [ ] 5.3 The landing scores in Lighthouse do not change
- [ ] 5.4 An adversarial `/code-review` pass; fix the confirmed findings
- [ ] 5.5 `openspec archive` in the same branch
- [ ] 5.6 After the push to `dev`: each precache address answers 200 there. On an iPhone, open the app online, accept the update and close it. Then, in airplane mode: a launch, a launch after sign-out, and a first language switch
