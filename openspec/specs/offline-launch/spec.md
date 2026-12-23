# offline-launch Specification

## Purpose
The app opens without a network. The person sees the app in their own language,
not the sign-in form and not a page that says the app is offline.

## Requirements

### Requirement: The app opens without a network

When the server gives no answer to a navigation to a screen of the app, the app
SHALL open that screen from the copy on the device. No answer means a network
failure or a wait of more than 3 seconds. An answer from the server MUST be used
as it is.

#### Scenario: A reload of the feed without a network

- **WHEN** a signed-in person reloads the feed without a network
- **THEN** the feed screen opens with the navigation of the app, at the same
  address

#### Scenario: The network accepts requests and never answers

- **WHEN** a signed-in person launches the installed app and no request gets an
  answer
- **THEN** the feed screen opens

#### Scenario: The server answers with an error

- **WHEN** the server answers a navigation with a 5xx
- **THEN** the person sees that answer, and the copy on the device is not used

### Requirement: A launch without an answer remembers the last session

A launch of the installed app SHALL open the feed when the server confirmed a
session on this device and did not refuse it since then. Otherwise a launch
without an answer SHALL open sign-in. The device MUST NOT store who the person
is for this purpose.

#### Scenario: A signed-in person launches the app in airplane mode

- **WHEN** a person who is signed in closes the app and launches it without a
  network
- **THEN** the feed opens, and the sign-in form does not appear

#### Scenario: A person who signed out launches the app in airplane mode

- **WHEN** a person signs out, closes the app and launches it without a network
- **THEN** sign-in opens with its texts, and no screen behind sign-in appears

#### Scenario: The session ended on the server

- **WHEN** a session was confirmed on this device and the server now answers 401
- **THEN** the person lands on sign-in, and the next launch without a network
  opens sign-in too

### Requirement: A magic link works on a slow network

The app SHALL wait for the server when a person opens a magic link, without a
limit of its own. After the link signs the person in, a slow next screen MUST
NOT send the person to sign-in. The answer to a magic link MUST NOT be stored on
the device.

#### Scenario: The link and the next screen are both slow

- **WHEN** a person who signed out earlier opens a new magic link, and the link
  and the feed each need more than 3 seconds
- **THEN** the person lands in the app and not on sign-in

### Requirement: Sign-out is final without a network

Sign-out SHALL take effect on the device at once, with or without a network.
When the network returns, the app SHALL end the session on the server before any
other request that needs a session.

#### Scenario: Sign-out in airplane mode

- **WHEN** a person signs out without a network, and later launches the app with
  a network
- **THEN** sign-in opens, and the old session no longer works on the server

### Requirement: The end of a session removes saved answers

When a session ends, by sign-out or by a refusal of the server, the app SHALL
remove the saved answers of the server from the device: the words, the account
and the photo.

#### Scenario: Another person signs in on the same browser

- **WHEN** the session of one person ends, another person signs in, and the
  network fails
- **THEN** no word, name or photo of the first person appears

#### Scenario: A second tab

- **WHEN** a person signs out in one tab
- **THEN** the screens behind sign-in in the other tabs close

#### Scenario: Back after a sign-out

- **WHEN** a person signed out, and somebody goes back to a screen of the app
- **THEN** sign-in opens

### Requirement: The texts are on the device

After the app is ready for use without a network, all its texts in each
supported language SHALL be available on the device. A screen MUST NOT show the
key of a text.

#### Scenario: A language that was never used

- **WHEN** a person opens the language setting, loses the network and selects a
  language for the first time
- **THEN** the screen shows its texts in that language
