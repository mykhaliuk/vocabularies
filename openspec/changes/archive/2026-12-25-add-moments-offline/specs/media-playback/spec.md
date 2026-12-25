# Spec Delta

## ADDED Requirements

### Requirement: The person's own recording plays before it is processed

While this device holds the original file of a recording, the player SHALL play that file,
also when the recording waits, is being sent or is being processed. When the recording
becomes ready, playback that runs MUST NOT stop.

#### Scenario: Right after the word was kept

- **WHEN** the person keeps a word with a recording and taps play at once
- **THEN** the recording plays from the device, without a request to the server

#### Scenario: It becomes ready while it plays

- **WHEN** the person listens to the file on the device, and the recording becomes ready
- **THEN** the sound goes on to its end

#### Scenario: The browser cannot play the original

- **WHEN** the browser does not support the format of the original file
- **THEN** the player says that the recording will play after it is processed
- **AND** it plays when it is ready

#### Scenario: Another device

- **WHEN** the recording is being processed, and the person opens the word on another device
- **THEN** that device shows that the recording is being processed, as before
