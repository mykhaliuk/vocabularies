## Purpose

The newest recordings of the person are on their device, so they play without a
network. They follow the kept words, stay within a limit, and belong to one session.

## ADDED Requirements

### Requirement: The device keeps the newest moments

The app SHALL copy the files of the newest ready moments to the device without an action
of the person, newest first, up to a fixed number and a fixed total size. The age of a moment is the
age of its word. Audio and video count alike.

#### Scenario: A moment that was never played

- **WHEN** the app had time to copy the moments, and the person opens it without a
  network
- **THEN** a recent audio or video plays to its end, also when it was never played before

#### Scenario: A new moment

- **WHEN** a new moment becomes ready while the app is open
- **THEN** the app copies it, and it plays without a network

#### Scenario: More moments than the limit

- **WHEN** the person has more moments than the limit allows
- **THEN** the newest ones are on the device, and the older ones are not
- **AND** a new moment takes the place of the oldest kept one

#### Scenario: The copy was interrupted

- **WHEN** the network is lost during the copy
- **THEN** the moments that are already on the device play
- **AND** the app continues with the missing ones when the network returns

#### Scenario: One file cannot be copied

- **WHEN** the file of one moment is missing, broken or too slow
- **THEN** the app copies the other moments, and it does not ask for that file again and
  again

### Requirement: The kept moments follow the kept words

The app SHALL remove the file of a moment when the kept words no longer show it. The app
MUST NOT remove a file because the kept words are incomplete or cannot be read.

#### Scenario: A deleted word

- **WHEN** the person deletes a word with a moment, here or on another device
- **THEN** its file is removed from this device after the app learns about the deletion

#### Scenario: A replaced moment

- **WHEN** the person replaces the moment of a word, and the new moment becomes ready
  while the word or the feed is open
- **THEN** the word plays the new recording without an action of the person
- **AND** the old file is removed

#### Scenario: The copy of the words was interrupted

- **WHEN** the kept words are incomplete
- **THEN** the files of the words that are missing stay on the device, unless their space is
  needed

### Requirement: Kept moments belong to one session

The end of the session SHALL remove all kept moments, with or without a network. A
moment of one person MUST NOT play for another person, also when the removal fails or
when a download ends after the session.

#### Scenario: Sign-out during a download

- **WHEN** the person signs out while a moment is downloaded, in this tab or in another
  one
- **THEN** no moment is on the device after that download ends

#### Scenario: The files could not be removed

- **WHEN** the removal of the files fails at the end of a session
- **THEN** no moment of that session plays, and the app tries the removal again at the
  next start, also when nobody signs in

### Requirement: Moments never cost the person their words

Kept moments SHALL give way to the kept words. When space is short, the app SHALL stop
the copy of moments. When the words do not fit, the app SHALL remove the kept moments.

#### Scenario: No space for a moment

- **WHEN** a moment does not fit on the device
- **THEN** the words stay on the device, the feed works, and the moment plays with a
  network
- **AND** the app does not remove and download the same moments at each start

#### Scenario: The storage stops answering

- **WHEN** the storage of the words gives no answer during the copy
- **THEN** the moments that are already on the device stay there

#### Scenario: No storage

- **WHEN** the browser gives no storage
- **THEN** every moment plays with a network as it does today, and nothing is downloaded
  in advance
