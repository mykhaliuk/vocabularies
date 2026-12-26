# profile-screen Specification

## Purpose
The profile tab is the place to manage the app: who the person is, and the
settings that apply to them. The settings stay usable when the server gives no
answer.

## Requirements

### Requirement: The profile tab shows whose account this is

The profile tab SHALL show the photo, the display name and the email address of
the signed-in person. Without a photo, or when the photo does not load, it
SHALL show the first letter of the name, or of the email address without a name.
The email address SHALL NOT look like something that can be changed here.

#### Scenario: A person with a name

- **WHEN** a person with a display name and no photo opens the profile tab
- **THEN** the screen shows the first letter, the name and the email address

#### Scenario: The photo does not load

- **WHEN** the profile answers and the photo does not load
- **THEN** the first letter takes its place and nothing else changes

#### Scenario: A person without a name

- **WHEN** a person without a display name opens the profile tab
- **THEN** the email address is under the photo, without a control next to it
- **AND** the place of the name shows an invitation to add it, and a tap on it opens the
  field

#### Scenario: The name is edited

- **WHEN** the person edits the name
- **THEN** the email address stays on the screen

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

### Requirement: The profile tab speaks as the person's own page

The texts of the profile tab MUST NOT ask the person questions or call their data "your". An
invitation to fill something in SHALL use the first person, and a message SHALL be neutral.

#### Scenario: Something is missing

- **WHEN** the person has no name, in any language of the app
- **THEN** the invitation and the hint of the field are in the first person

### Requirement: The profile tab leads to the people

The profile tab SHALL have a link to the list of the people. The link SHALL work without a
network. The way back from the list leads to the profile tab, also when the list was opened by
its address.

#### Scenario: There and back

- **WHEN** the person opens the list from the profile tab and goes back
- **THEN** the profile tab is on the screen

#### Scenario: Opened by its address

- **WHEN** the list is the first screen of the app, and the person taps the back arrow
- **THEN** the profile tab opens
