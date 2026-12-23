## ADDED Requirements

### Requirement: The profile tab shows whose account this is

The profile tab SHALL show the photo, the display name and the email address of
the signed-in person. Without a photo, or when the photo does not load, it
SHALL show the first letter of the name. Without a display name it SHALL use
the email address in its place.

#### Scenario: A person with a name

- **WHEN** a person with a display name and no photo opens the profile tab
- **THEN** the screen shows the first letter, the name and the email address

#### Scenario: The photo does not load

- **WHEN** the profile answers and the photo does not load
- **THEN** the first letter takes its place and nothing else changes

### Requirement: The profile tab shows how many words the person keeps

The screen SHALL show the number of the person's own words. It MUST leave the
number out when it is not known, and it MUST NOT count another person's words.

#### Scenario: Words of two people

- **WHEN** one person keeps three words, another keeps one, and the first opens
  the profile tab
- **THEN** the screen shows "3 words"

#### Scenario: The count does not load

- **WHEN** the request for the count fails
- **THEN** the screen shows no number, and the rest works

#### Scenario: A word kept from this screen

- **WHEN** the person keeps a new word with the compose button on this screen
- **THEN** the number goes up by one without a reload

### Requirement: The person changes their name and photo on the profile tab

The person SHALL be able to change the display name and the photo without
leaving the screen. A failed change MUST say so and MUST keep the typed name
and the present photo.

#### Scenario: A new name

- **WHEN** the person saves a new name
- **THEN** the screen shows it, also after a reload

#### Scenario: The name does not save

- **WHEN** the request to save the name fails
- **THEN** the screen says so and the typed name stays in the field

#### Scenario: A file that is not a photo

- **WHEN** the person chooses a file that is not PNG or JPEG
- **THEN** the screen says which files work, and nothing is sent

### Requirement: The person sets the language and theme on the profile tab

The screen SHALL let the person choose English, French or Ukrainian, and a
system, light or dark theme. A choice SHALL apply at once and survive a reload.

#### Scenario: Dark theme

- **WHEN** the person chooses the dark theme and reloads
- **THEN** the app is dark, and the control shows dark

#### Scenario: Ukrainian

- **WHEN** the person chooses Ukrainian and reloads
- **THEN** the app is in Ukrainian

### Requirement: Settings stay usable when the server gives no answer

When the profile request gets no answer or fails with anything but a 401, the
screen SHALL keep the language, the theme and sign-out usable. In place of the
name and photo it SHALL show a message and an offer to try again, unless they
are already on the screen; then they stay. It MUST NOT show the error page.

#### Scenario: The first request fails

- **WHEN** the person opens the profile tab, and the network is lost or the
  server answers with a 5xx
- **THEN** a message and "try again" are inside the screen
- **AND** the theme control works

#### Scenario: Try again

- **WHEN** the person taps "try again" and the request answers
- **THEN** the name and photo take the place of the message

### Requirement: The person signs out on the profile tab

Sign-out SHALL end the session, remove the person's data from the device's
caches and memory, and leave the app area. The data MUST be removed also when
the request fails.

#### Scenario: Sign out

- **WHEN** the person signs out
- **THEN** the landing opens and the old session gives no access

#### Scenario: The sign-out request fails

- **WHEN** the person signs out and the request fails
- **THEN** no words of that person stay in the caches or the memory of the app

### Requirement: Every sign-in leads to the feed

A completed sign-in SHALL lead to the feed. The page that shows the
confirmation code SHALL offer the feed to a person who stays in that browser.

#### Scenario: The person stays in the browser

- **WHEN** the person follows "continue" on the page with the confirmation code
- **THEN** the feed opens
