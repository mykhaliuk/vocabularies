## ADDED Requirements

### Requirement: The device keeps the profile photo

After the profile photo was on the screen once, the device SHALL keep it. Later
visits SHALL show it without another download, for as long as the photo is the
same. This MUST also hold after the app is closed and opened.

#### Scenario: A second visit

- **WHEN** a person who saw their photo leaves the profile tab and comes back
- **THEN** the photo is on the screen and nothing is downloaded from storage

#### Scenario: The app is opened again

- **WHEN** a person who saw their photo opens the app in a new page
- **THEN** the profile tab shows the photo with no download

#### Scenario: A new photo on this device

- **WHEN** the person uploads another photo
- **THEN** the new photo shows at once, also after a reload, with no download

#### Scenario: A new photo from another device

- **WHEN** the photo changed on another device
- **THEN** the profile tab downloads the new photo once and shows it

### Requirement: The kept photo belongs to one session

Sign-out, and a session that ended while the profile was open, SHALL remove the
kept photo from the device. The screen MUST NOT show a kept photo to a person
that it does not belong to.

#### Scenario: Sign-out

- **WHEN** the person signs out
- **THEN** no photo stays on the device

#### Scenario: The session has ended

- **WHEN** the profile request answers 401
- **THEN** no photo stays on the device

#### Scenario: Another person on the same device

- **WHEN** the device keeps the photo of one person and another person without a
  photo opens the profile tab
- **THEN** the screen shows the first letter of the second person's name

## MODIFIED Requirements

### Requirement: Settings stay usable when the server gives no answer

When the profile request gets no answer or fails with anything but a 401, the
screen SHALL keep the language, the theme and sign-out usable. In place of the
name it SHALL show a message and an offer to try again, unless the name is
already on the screen; then it stays. A kept photo SHALL stay visible when the
app knows that it belongs to the signed-in person. It MUST NOT show the error page.

#### Scenario: The first request fails

- **WHEN** the person opens the profile tab, and the network is lost or the
  server answers with a 5xx
- **THEN** a message and "try again" are inside the screen
- **AND** the theme control works

#### Scenario: Try again

- **WHEN** the person taps "try again" and the request answers
- **THEN** the name and photo take the place of the message

#### Scenario: The network is lost and the device keeps the photo

- **WHEN** the network is lost while the app is open, and a person who saw their
  photo before opens the profile tab
- **THEN** the photo is on the screen, above the message
