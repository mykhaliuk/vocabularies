# Spec Delta

## MODIFIED Requirements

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
