## MODIFIED Requirements

### Requirement: Settings stay usable when the server gives no answer

When the profile request gets no answer or fails with anything but a 401, the
screen SHALL keep the language, the theme and sign-out usable. In place of the
name it SHALL show a message and an offer to try again, unless the name is
already on the screen or on the device; then it shows the name. A kept photo SHALL stay visible when the
app knows that it belongs to the signed-in person. It MUST NOT show the error page.

#### Scenario: The first request fails

- **WHEN** the person opens the profile tab, the device keeps no copy of the
  account, and the network is lost or the server answers with a 5xx
- **THEN** a message and "try again" are inside the screen
- **AND** the theme control works

#### Scenario: Try again

- **WHEN** the person taps "try again" and the request answers
- **THEN** the name and photo take the place of the message

#### Scenario: The network is lost and the device keeps the photo

- **WHEN** a person who saw their photo before opens the profile tab without a
  network, also after the app was closed and opened
- **THEN** the photo, the name and the email address are on the screen
