# words-waiting-to-send Specification

## Purpose

A new word is safe from the moment the person keeps it, with or without a network. It
waits on the device, and it reaches the server exactly once, for the right person.

## Requirements

### Requirement: A word can be kept without a network

When the person keeps a new word, the app SHALL store it on the device
before it closes the form, and SHALL show it at the top of the feed without waiting for the
server. The word MUST survive a restart of the app.

#### Scenario: No network

- **WHEN** the person writes a word without a network and taps "Keep"
- **THEN** the form closes, and the word is at the top of the feed with its meaning and
  its speaker

#### Scenario: A restart

- **WHEN** a word waits, and the person closes the app and opens it without a network
- **THEN** the word is still in the feed and still waits

#### Scenario: The first word of a person

- **WHEN** a person without words keeps one without a network
- **THEN** the feed shows that word, and it does not say that there are no words

#### Scenario: The device cannot store it

- **WHEN** the storage of the device is blocked or full
- **THEN** the app sends the word directly
- **AND** if that fails too, the form stays open with the text and says that the word was
  not saved

### Requirement: The person sees what the server does not have yet

A word that waits SHALL have a visible mark. The mark MUST NOT flash when the server
answers at once.

#### Scenario: Waiting

- **WHEN** a word could not be sent yet
- **THEN** its card says that it waits to be sent

#### Scenario: A good network

- **WHEN** the server accepts the word at once
- **THEN** the card shows no mark, and the word does not jump or appear twice

#### Scenario: A tap on a word that waits

- **WHEN** the person taps the card of a word that waits
- **THEN** no screen opens that says the word does not exist

### Requirement: A waiting word goes out by itself

The app SHALL send the waiting words, oldest first, when it starts, when the network
returns, when the person comes back to it, and at intervals while it is open. A failure that can
pass, such as no network, a timeout, a 429 or a 5xx, MUST NOT remove a word.

#### Scenario: The network returns

- **WHEN** words wait and the network returns while the app is open
- **THEN** all of them reach the server without an action of the person, and the marks go away

#### Scenario: The server fails for some time

- **WHEN** the device has a network, and the server answers with a 5xx and works again later
- **THEN** the word waits and then goes out without an action of the person

#### Scenario: One word always fails

- **WHEN** the server answers one waiting word with a 5xx each time
- **THEN** the other waiting words are sent

#### Scenario: Many words after a sign-in

- **WHEN** a person signs in and several of their words wait
- **THEN** the words are sent, and all the older words are in the feed too

#### Scenario: An answer that is not from the app

- **WHEN** a network answers the request with a page of its own and the status 200
- **THEN** the word still waits

### Requirement: A word is created exactly once

The server SHALL create one word for one act of keeping, whatever number of times it is sent. A
repeated request MUST return the word that exists and MUST NOT change it.

#### Scenario: The answer was lost

- **WHEN** the server creates the word, its answer does not arrive, and the app sends again
- **THEN** the person has one such word

#### Scenario: The word changed since

- **WHEN** the answer was lost, the person changed the word meanwhile, and the app sends again
- **THEN** the word keeps the change

#### Scenario: Two tabs send the same word

- **WHEN** two tabs of the app send the same waiting word at the same time
- **THEN** the person has one such word

#### Scenario: The id belongs to another person

- **WHEN** a request brings an id that belongs to a word of somebody else
- **THEN** the server refuses it, and it tells nothing about that word

### Requirement: The word keeps its day

The day of a word SHALL be the local day on which the person kept it, also when it
is sent later.

#### Scenario: Sent three days later

- **WHEN** a word waits for three days and is then sent
- **THEN** the word shows the day on which it was written, and the age of the speaker on
  that day

#### Scenario: A word with a recording

- **WHEN** a word with a recording waits for three days and is then sent
- **THEN** the word shows the day on which it was written

### Requirement: The form works without a network

Without a network, the form SHALL offer the kept people, also those without words. The form
SHALL refuse a text that is longer than the server accepts before it keeps the word.

#### Scenario: A known speaker

- **WHEN** the person opens the form without a network, and the device keeps the people
- **THEN** each of them can be chosen, and the word keeps them when it is sent

#### Scenario: A text that is too long

- **WHEN** a field is longer than the server accepts
- **THEN** the person cannot exceed the limit in the form

### Requirement: A waiting word can be deleted

The person SHALL be able to delete a word that waits, with a question first. A deleted word MUST NOT
come back, also when the server had accepted it without the device knowing.

#### Scenario: Never sent

- **WHEN** the person deletes a word that waits, and the network returns
- **THEN** the word does not reach the server

#### Scenario: The server had it already

- **WHEN** the answer to a sent word was lost, and the person deletes the word without a
  network
- **THEN** the word is not in the feed, and it is removed from the server when the network
  returns

#### Scenario: Another tab

- **WHEN** the person deletes a waiting word in one tab while another tab sends it
- **THEN** the word does not stay in the feed or on the server

### Requirement: A refused word is not lost

When the server refuses a word for a reason that does not pass, the app SHALL keep it, say that it was
not sent, and offer to try again or to delete it. A refused word MUST NOT stop the others.

#### Scenario: One word is refused

- **WHEN** two words wait, and the server refuses the first one
- **THEN** the second one is sent
- **AND** the first one stays in the feed with its text and the two actions

### Requirement: Waiting words belong to one person

The app SHALL show and send a waiting word only for the person who wrote it. The server SHALL refuse a
word that names another account than the one that is signed in.

#### Scenario: The session expired

- **WHEN** words wait, and the server says that the session is over
- **THEN** the sign-in screen says that words on this device wait to be sent, without their
  text
- **AND** after the same person signs in, the words are in the feed and are sent

#### Scenario: The session ends while the form is open

- **WHEN** the session is over when the person taps "Keep"
- **THEN** the word is kept for its author, or the form stays open with the text

#### Scenario: The session ends while another word is written

- **WHEN** a waiting word is refused because the session is over, and the form is open
- **THEN** the form stays open with its text until the person closes it or keeps the word

#### Scenario: Another person signed in while the form was open

- **WHEN** the form was opened by one person, and another one signs in in another tab before "Keep"
- **THEN** the word is not stored or created for the other person

#### Scenario: Another person signs in

- **WHEN** words wait, and another person signs in on the same device
- **THEN** that person does not see the words, and the words are not sent to their account
- **AND** the words are still there when the first person signs in again

#### Scenario: The account changes while a word is on its way

- **WHEN** another tab signs in as another person just before a waiting word is sent
- **THEN** the server creates no word, and the word still waits for its author

### Requirement: Sign-out does not lose words in silence

When words or recordings wait, a sign-out SHALL first try to send them. If some remain, the app SHALL ask before it
signs out, and SHALL delete them only after the person agrees.

#### Scenario: With a network

- **WHEN** words wait, the network works, and the person signs out
- **THEN** the words are sent, and no question appears

#### Scenario: Without a network

- **WHEN** words wait without a network, and the person signs out
- **THEN** the app says how many words were not sent, refused ones included, and offers to stay or to sign out and
  delete them

#### Scenario: The person agrees

- **WHEN** the person chooses to sign out and delete
- **THEN** no waiting word of that person is on the device, and the app starts to send none of them
  later

#### Scenario: The words cannot be removed

- **WHEN** the person agrees, and the device cannot remove the words
- **THEN** the app signs out and says that the words are still on the device
- **AND** nobody else can see them

#### Scenario: A recording whose word is on the server

- **WHEN** a word was sent and its recording still waits, and the person signs out
- **THEN** the question counts that recording

#### Scenario: A recording is deleted with the session

- **WHEN** the person chooses to sign out and delete, and a recording waits
- **THEN** its file is not on the device, and it is never sent

### Requirement: A removed speaker does not hold a word back

A waiting word whose speaker was removed before it arrived SHALL reach the server once, with the
name that it was written with. This MUST also hold for its recording, and when the removal
happened on another device.

#### Scenario: Removed on another device

- **WHEN** a word with a recording waits, its speaker is removed on another device, and the
  network returns
- **THEN** the word and its recording arrive once, with the name of the speaker

#### Scenario: An old version of the app

- **WHEN** an old version sends such a word without the name
- **THEN** the server refuses it, and it MUST NOT create the word as the person's own
