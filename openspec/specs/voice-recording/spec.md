# voice-recording Specification

## Purpose

A person records the voice of someone they love inside the word form, listens to it, and keeps
it with the word, without another app.

## Requirements

### Requirement: A voice can be recorded in the word form

The word form SHALL offer to record a voice as its main way to add a clip, and to upload a file
as the second one. It SHALL ask for the microphone only after the person taps to record.

#### Scenario: The form opens

- **WHEN** the person opens the form for a new word
- **THEN** it shows a large button to record, a line to upload a file, and no question about the
  microphone

#### Scenario: A plan without videos

- **WHEN** the plan of the person has no videos
- **THEN** the line offers to upload a voice clip only, and the note about premium stays

#### Scenario: The browser cannot record

- **WHEN** the browser has no way to record, or the limits of the person are not known
- **THEN** the form offers the upload only, as before

### Requirement: The person sees that the recording runs

While it records, the form SHALL show the elapsed time, the limit, the loudness of the voice and a
button to stop. It SHALL keep the screen on where the browser allows it. A failure to show the
loudness or to keep the screen on MUST NOT stop the recording.

#### Scenario: Recording

- **WHEN** the person taps to record and allows the microphone
- **THEN** the time runs, the wave follows the voice, and "Stop" is there

#### Scenario: No loudness

- **WHEN** the browser gives no loudness
- **THEN** the recording runs, and the wave stays flat

### Requirement: A recording ends at the limit and is kept

The app SHALL stop a recording by itself at the audio limit of the person's plan, and count down
its last 10 seconds. A recording that reached the limit MUST be accepted by the server.

#### Scenario: The limit

- **WHEN** the recording reaches 3 minutes
- **THEN** it stops, and the form offers it to listen to

### Requirement: The person can listen before keeping the word

After a recording the form SHALL offer to play it, to record again and to remove it. A new
recording SHALL replace the first one only when it is done.

#### Scenario: Listening

- **WHEN** the person stops the recording and taps play
- **THEN** it plays from the device, also without a network

#### Scenario: Recording again

- **WHEN** the person records again and stops
- **THEN** the form holds the new recording only

#### Scenario: The second try fails

- **WHEN** the person taps to record again and the microphone is refused
- **THEN** the form says so, and the first recording is still there to play

#### Scenario: Another file is not chosen after a failed send

- **WHEN** a recording could not be sent, and the person opens the picker and closes it
- **THEN** the recording is still in the form

### Requirement: An interrupted recording keeps what was said

When the phone takes the microphone away, or the person leaves the app, the app SHALL end the
recording, keep what was recorded until then, and say that it stopped early. It MUST NOT continue
to record in the background.

#### Scenario: The screen is locked

- **WHEN** the person locks the phone during a recording and comes back
- **THEN** the form says that the recording stopped early, and the part before the lock plays

#### Scenario: Nothing was recorded

- **WHEN** the recording ends before any sound was stored
- **THEN** the form says that nothing was recorded, and offers another try

#### Scenario: The phone is in a call

- **WHEN** another app holds the microphone, and it gives no sound from the start
- **THEN** the recording ends at once, and the form says that it did not work

### Requirement: A refused microphone leaves a way forward

When the app cannot use the microphone, the form SHALL say so and offer another try and the
upload. The word MUST stay keepable without a clip.

#### Scenario: Refused

- **WHEN** the person refuses the microphone
- **THEN** the form says that it cannot use the microphone, and offers "try again" and "upload a
  clip"
- **AND** "Keep" works for the word

### Requirement: An unfinished recording is neither kept nor left running

"Keep" SHALL wait while the app asks for the microphone or records. To close the form during a
recording SHALL ask first. When the form closes, the app MUST release the microphone.

#### Scenario: Keep during a recording

- **WHEN** the recording runs
- **THEN** "Keep" is not available until it stops

#### Scenario: Cancel during a recording

- **WHEN** the person taps "Cancel" during a recording and confirms
- **THEN** the form closes, the recording is gone, and the microphone is off

#### Scenario: The answer comes after the form is closed

- **WHEN** the person closes the form while the phone asks for the microphone, and then allows it
- **THEN** nothing is recorded, and the microphone is off

#### Scenario: The form opens again

- **WHEN** the person cancelled a recording and opens the form again
- **THEN** the form shows its first state, and no sound plays

### Requirement: A recording is kept like each other clip

A recording SHALL reach the word in the same way as an uploaded voice clip, for a new word and for
a word that exists.

#### Scenario: A new word without a network

- **WHEN** the person records a voice without a network and taps "Keep"
- **THEN** the word is in the feed with the recording, which plays and is sent later

#### Scenario: The recording becomes ready

- **WHEN** the server has a recording that this form made
- **THEN** the word shows it as ready, and it plays

#### Scenario: A word that has a clip

- **WHEN** the person opens a word with a clip, taps "Replace", records and saves
- **THEN** the word gets the new recording

#### Scenario: A word that has a clip, without a network

- **WHEN** the person replaces the clip of a word with a recording and saves without a network
- **THEN** the form stays open with the recording, and offers another try

#### Scenario: The person changes their mind

- **WHEN** the person taps "Replace" and then goes back
- **THEN** the clip of the word stays
