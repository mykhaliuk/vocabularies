## MODIFIED Requirements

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
