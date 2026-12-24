no ticket yet — the owner asked for this directly; the launch runs without tickets

## Why

A new person has no display name. The profile tab then shows their email address in
the place of the name, next to the pencil. It looks as if the pencil changes the
address, and it does not. The texts of the tab also speak to the person ("your
name"), but the tab is the person's own page.

## What Changes

- The email address is always under the photo, without a control, also while the name is
  edited. The name comes after it.
- Without a name, its place shows "Add my name". The text itself opens the field.
- The texts of the tab do not address the person: the invitation and the hint of the
  field use the first person, and the messages are neutral. In three languages.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `profile-screen`: the place of the email address, the state without a name, and the
  voice of the texts.

## Non-goals

- Changing the email address.
- The texts of other screens.

## Impact

`components/profile/Identity.vue`, three locale files and the e2e tests of the tab. No
change of the server or the database.
