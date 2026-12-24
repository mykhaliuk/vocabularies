## Why

A signed-in person who opens the site in a browser sees the landing and finds no
way into the app. The only links are at the end of the page, and they lead to the
sign-in form.

## What Changes

- The header of the landing has a button that opens the app, in each language.
- It takes the place of the "why vocabu" link. The footer keeps that link.
- The header stays on the screen while the page scrolls. It was meant to, but
  `overflow-x: hidden` on the page wrapper prevented it.
- On a phone the header has two rows. The language and theme switches scroll away,
  and the logo and the button stay. One row was already 17px too wide at 375px.

## Capabilities

### New Capabilities

- `landing-entry`: how a visitor gets from the landing into the app.

### Modified Capabilities

None.

## Non-goals

- **A label that depends on the session.** The landing is prerendered and makes no
  session request for web visitors. The button leads to `/feed`, and the guard of
  that page sends a person without a session to the sign-in form.
- **An automatic redirect from the landing.** The person must be able to read it.

## Impact

- `components/landing/Page.vue` and its three copy files. No API or database change.
