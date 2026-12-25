# words-on-device Specification

## ADDED Requirements

### Requirement: The copy follows a change of a person

When the server accepts a change or a removal of a person, the app SHALL change all the kept
words of that person at once. An answer from before the change, to a read or to another change, MUST
NOT leave the old name in the copy. When the app learns of a change that another device made, the words
SHALL follow it.

#### Scenario: A new name, then no network

- **WHEN** a person is renamed, the app closes, and it opens without a network
- **THEN** each word of that person in the feed and on the word screen has the new name

#### Scenario: A removal, then no network

- **WHEN** a person is removed, the app closes, and it opens without a network
- **THEN** their words are there with the name, without relation and age

#### Scenario: A read is on its way

- **WHEN** a person is renamed while a read of the words is still travelling
- **THEN** the late answer does not bring the old name back

#### Scenario: A creation is on its way

- **WHEN** a person is renamed while the answer to a new word of that person is still travelling
- **THEN** the word has the new name after the app read the words again, without an action of the person

#### Scenario: Another device

- **WHEN** a person was renamed on another device, and the app starts with a network
- **THEN** the words and the list have the new name, also after a later launch without a network

#### Scenario: The list knows more than the words

- **WHEN** a person was renamed on another device while the app was open here, and the person opens the
  list of the people
- **THEN** also the words after the first page of the feed get the new name

#### Scenario: The server rendered the new name

- **WHEN** the feed comes from the server with a new name, the copy has the old one, and the words fail to load
- **THEN** the new name stays on the screen

### Requirement: The device keeps the list of the people

The app SHALL copy the list of the people to the device together with the words. The list SHALL
follow the rules of the kept words for the end of a session and for another account.

#### Scenario: Sign-out

- **WHEN** the person signs out
- **THEN** the app shows the list to nobody, also when a tab with an earlier version of the app
  did the sign-out
- **AND** the next start of the present version deletes what such a tab left

#### Scenario: Another person signs in

- **WHEN** another person signs in on the same browser, and the network fails
- **THEN** nobody from the list of the first person appears
