# words-on-device Specification

## Purpose

The words of the person are on their device, so the person can read all of them
without a network. The copy follows the server, and it belongs to one session.

## Requirements

### Requirement: The device keeps all the words of the person

After a sign-in, the app SHALL copy all the words of the person to the device
without an action of the person. The copy SHALL hold everything that the feed and
the word screen show. The files of the moments have their own rules, in
`moments-on-device`.

#### Scenario: A word that was never opened

- **WHEN** a person with more words than one page of the feed used the app with a
  network, closes it, and opens it without a network
- **THEN** each word is in the feed, in the same order
- **AND** the screen of a word that was never opened shows its text, meaning,
  story, date and speaker

#### Scenario: The copy was interrupted

- **WHEN** the network is lost before all the words are on the device
- **THEN** the feed shows the words that are there, and it does not say that these
  are all the words
- **AND** the app continues the copy when the network returns

#### Scenario: Nothing was copied yet

- **WHEN** a signed-in person opens the feed without a network, and the device
  holds no copy
- **THEN** the feed says that the words could not be loaded and offers to try
  again, and it does not say that the person has no words

### Requirement: Kept words appear before the answer of the server

When the feed or a word opens inside the app, or from the copy of the app on the
device, the screen SHALL show the kept words without waiting for the server. A
newer answer SHALL then replace them in place.

#### Scenario: The server is slow

- **WHEN** the person opens the feed, and the server has not answered yet
- **THEN** the kept words are on the screen, and no loading state replaces them

#### Scenario: The server fails

- **WHEN** the words are on the device, and the server answers with a 5xx or gives
  no answer
- **THEN** the kept words stay on the screen

### Requirement: The copy follows the server

The app SHALL bring the copy up to date when it starts, when the network returns,
and when the person comes back to the app after more than 5 minutes. A change that
the person makes on this device SHALL be in the copy as soon as the server accepts
it. An answer from before a change that the person made MUST NOT undo that change.

#### Scenario: A word was removed on another device

- **WHEN** a word was removed on another device, and the app starts with a network
- **THEN** the word is not in the feed, also after a later launch without a network

#### Scenario: A word is deleted here and the network is lost

- **WHEN** the person deletes a word, closes the app, and opens it without a network
- **THEN** the word is not in the feed

#### Scenario: A word is changed here and the network is lost

- **WHEN** the person changes a word, closes the app, and opens it without a network
- **THEN** the word shows the change

#### Scenario: An answer from before the change

- **WHEN** the person deletes or changes a word while an earlier request for the
  words is still travelling
- **THEN** the late answer does not bring the old word back

#### Scenario: A deletion overtakes a change

- **WHEN** the person changes a word and deletes it before the server answers the
  change, and the answer to the change arrives last
- **THEN** the word stays deleted, also after a launch without a network

#### Scenario: A return to the app

- **WHEN** a word was added on another device, and the person comes back to the open
  app after more than 5 minutes
- **THEN** the word appears without an action of the person

### Requirement: Kept data belongs to one session

The app SHALL show kept data only while this device has a session. The end of the
session SHALL remove all kept data from the device, with or without a network. The
app MUST NOT show the kept data of one person to another person. Words that the
server does not have yet have their own rules, in `words-waiting-to-send`.

#### Scenario: Sign-out while words are copied

- **WHEN** the person signs out while the app still copies words, in this tab or in
  another one
- **THEN** no word is on the device after the sign-out

#### Scenario: The data could not be removed

- **WHEN** the removal of the kept data fails at the end of a session
- **THEN** the app shows none of it to anybody, and it tries the removal again at the
  next start
- **AND** the next person can use the app with a network

#### Scenario: Another person signs in

- **WHEN** another person signs in on the same browser, and the network fails
- **THEN** no word, name or photo of the first person appears

#### Scenario: The server names another account

- **WHEN** the server answers with an account that is not the kept account
- **THEN** the app removes the kept data and copies the words of the new account

### Requirement: The app works when the device cannot keep data

When the storage of the browser is blocked, full or does not answer, the app SHALL
work with a network as it does with storage.

#### Scenario: Blocked storage

- **WHEN** the browser gives no storage, and the person opens the feed with a network
- **THEN** the words appear, and the person can add, change and delete a word

#### Scenario: Storage is full

- **WHEN** new words do not fit on the device while the feed is open
- **THEN** the words on the screen stay there, and the new words appear too
