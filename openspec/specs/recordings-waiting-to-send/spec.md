# recordings-waiting-to-send Specification

## Purpose

The recording of a new word is safe from the moment the person keeps the word, with or
without a network. It waits on the device, can be played there, and reaches the server
exactly once, for the right person.

## Requirements

### Requirement: A recording can be kept without a network

When the person keeps a new word with a recording, the app SHALL store the word and the
file on the device together before it closes the form. Both MUST survive a restart of the
app.

#### Scenario: No network

- **WHEN** the person writes a word with an audio or a video without a network and taps
  "Keep"
- **THEN** the form closes, and the word is at the top of the feed with its recording

#### Scenario: A restart

- **WHEN** a recording waits, and the person closes the app and opens it without a network
- **THEN** the word is in the feed, and its recording plays to its end

### Requirement: A recording that does not fit is not lost in silence

Recordings that wait SHALL take at most 500 MB in total. When the device cannot store one,
the app SHALL send it directly. If that is not possible, the form MUST stay open with the
text and the file, and say why.

#### Scenario: No space, with a network

- **WHEN** the recording does not fit on the device, and there is a network
- **THEN** the word and the recording are sent from the form, which shows the progress

#### Scenario: No space and no network

- **WHEN** the recording does not fit on the device, and there is no network
- **THEN** the form stays open with the text and the file, and says that this recording
  does not fit on the device
- **AND** the person can remove the recording and keep the word

#### Scenario: A change after a failed direct send

- **WHEN** a direct send failed, the person changes the text or the file and taps "Keep" again, and
  the device can store a note of some bytes
- **THEN** the person ends with one word, with the changed text and file

#### Scenario: Copies of older recordings use the space

- **WHEN** a new recording does not fit, and the device holds copies of recordings that the
  server has
- **THEN** those copies are removed, and the new recording is stored

### Requirement: The recording goes out by itself after its word

The app SHALL send the word first and its recording after it, without an action of the
person, when it starts, when the network returns, when the person comes back to it, and at
intervals while it is open. An upload MUST NOT hold the sending or the reading of words.

#### Scenario: The network returns

- **WHEN** a word with a recording waits, and the network returns while the app is open
- **THEN** the word and its recording reach the server, and the recording becomes ready

#### Scenario: A long upload

- **WHEN** a large file is on its way, and the person keeps another word
- **THEN** that word reaches the server before the upload ends, and the feed shows new words

#### Scenario: The connection stops during the upload

- **WHEN** the upload stops, or it makes no progress for some time
- **THEN** the recording waits, and the app sends it again later

#### Scenario: An upload that fails again and again

- **WHEN** each try fails while the app stays open
- **THEN** the time between two tries grows, until the network returns, the person comes
  back or asks for another try

### Requirement: A recording arrives exactly once

A word SHALL get one recording for one act of keeping, whatever number of times its parts
are sent. A repeat MUST NOT replace a recording that the word got in another way.

#### Scenario: The answer to the upload was lost

- **WHEN** the file is stored, its answer does not arrive, and the app tries again
- **THEN** the word has this one recording

#### Scenario: Stored but not confirmed

- **WHEN** the file is stored, and the app closes before it confirms
- **THEN** the app confirms at its next start and does not send the file again

#### Scenario: Two tabs

- **WHEN** two tabs of the app are open while a recording waits
- **THEN** the word gets this one recording, and it is not lost

#### Scenario: The word got a recording on another device

- **WHEN** a recording waits, and the person adds another one to the word on another device
- **THEN** the recording from the other device stays
- **AND** the app says that the waiting one was not sent, and does not delete it by itself

### Requirement: The person sees where the recording is

A recording that the server does not have yet SHALL have a visible mark on the card and on
the screen of the word: that it waits, how much of it is sent, or that it was not sent. The
mark MUST NOT flash when the recording is sent at once.

#### Scenario: Waiting

- **WHEN** the word is on the server and its recording could not be sent yet
- **THEN** the card and the screen of the word say that the recording waits

#### Scenario: On its way

- **WHEN** the file is being sent
- **THEN** the card shows how much of it is sent

### Requirement: A refused recording is not lost

When the server or the storage refuses a recording for a reason that does not pass, the app
SHALL keep the word and the file, say that the recording was not sent, and offer to try
again or to remove the recording. A refused recording MUST NOT stop the others.

#### Scenario: A video without the right to add videos

- **WHEN** the server refuses a video because the plan of the person has no videos
- **THEN** the word stays, and the card says that the video was not sent and why

#### Scenario: The person removes it

- **WHEN** the person removes a refused recording
- **THEN** the word stays without a recording, and the file is not on the device

#### Scenario: The file is missing

- **WHEN** the device no longer holds the file of a waiting recording
- **THEN** the word goes out, and the card says that the recording was lost on this device

### Requirement: Deleting or changing the word ends the wait

The file of a waiting recording SHALL leave the device when the person deletes the word, or
removes or replaces its recording. That recording MUST NOT come back.

#### Scenario: The word is deleted during the upload

- **WHEN** the person deletes the word while its file is being sent
- **THEN** the upload stops, the file is not on the device, and the word does not come back

#### Scenario: The recording is replaced in the form

- **WHEN** a recording waits, and the person changes the word and picks another file
- **THEN** the word ends with the new recording, and the waiting one leaves the device

#### Scenario: The replacement fails

- **WHEN** the new file cannot be sent, and the person closes the form
- **THEN** the first recording still waits and is sent later

#### Scenario: The recording is removed without a network

- **WHEN** a recording waits, and the person removes it without a network and closes the app
- **THEN** the word stays without a recording, also after the network returns

#### Scenario: The recording was removed on another device

- **WHEN** the file is on its way, and the person removes the recording on another device
- **THEN** the word stays without a recording

#### Scenario: The word was deleted on another device

- **WHEN** a recording waits, and its word is deleted on another device
- **THEN** the recording is not sent, and the word and the file leave this device

### Requirement: Waiting recordings belong to one person

The app SHALL show, play and send a waiting recording only for the person who kept it. The
end of a session SHALL hide it and MUST NOT delete it, except after a sign-out that the
person confirmed.

#### Scenario: The session expired

- **WHEN** a recording waits, and the server says that the session is over
- **THEN** nobody can play it on this device
- **AND** after the same person signs in, it is in the feed and is sent

#### Scenario: Another person signs in

- **WHEN** a recording waits, and another person signs in on the same device
- **THEN** that person neither sees nor plays it, and it is not sent to their account

#### Scenario: The account changes during the send

- **WHEN** another tab signs in as another person while a recording is being sent
- **THEN** no word of that person gets it, and it still waits for its author

### Requirement: The copy goes when the server has the recording

After the server accepted a recording, the file on the device SHALL be a copy only. The app
SHALL remove it when the recording is ready, failed or replaced, when the word is gone, and
at the end of the session.

#### Scenario: Ready

- **WHEN** the recording becomes ready
- **THEN** it plays without an action of the person, and the original file leaves the device

#### Scenario: The server cannot process it

- **WHEN** the server accepted the file and then cannot process it
- **THEN** the word says that this recording did not work, and the file leaves the device

#### Scenario: The word is open

- **WHEN** the screen of the word is open while its recording is sent and processed
- **THEN** it shows the ready recording without an action of the person

#### Scenario: The session ends while the server processes it

- **WHEN** the server has the recording, and the person signs out
- **THEN** no question appears for it, and its file is not on the device
