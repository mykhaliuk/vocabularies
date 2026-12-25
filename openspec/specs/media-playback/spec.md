# media-playback Specification

## Purpose
Playing back the audio or video attached to an entry, from the signed URLs the
API hands out on demand, and behaving predictably when one of those URLs does
not load.

## Requirements

### Requirement: A playback attempt refreshes its URL at most once

A moment on the device SHALL play from there, and another one from a signed URL, which
can expire. After the first failure of an attempt the client SHALL make one further try,
with a fresh URL. A second failure in the same attempt SHALL NOT cause another try: the
client MUST stop and report the media as unavailable.

#### Scenario: A stale signature recovers on the one refresh

- **WHEN** playback fails once because the signed URL has expired
- **THEN** the client resolves a fresh URL, resumes playback, and reports no
  failure to the person

#### Scenario: A permanently unplayable object stops after one refresh

- **WHEN** the object behind the URL cannot be played for a reason a fresh
  signature does not fix — it is missing, forbidden, or blocked by the bucket
- **THEN** the client resolves a fresh URL exactly once, and on the second
  failure stops requesting and shows the media as unavailable
- **AND** it issues no further playback or entry requests until the person
  asks again

#### Scenario: Several players on screen do not multiply requests

- **WHEN** more than one entry with unplayable media is asked to play
- **THEN** each player independently stops after its own single refresh, so the
  total number of requests stays proportional to the number of times the person
  asked

#### Scenario: A kept moment needs no network

- **WHEN** the moment is on the device, and the person plays it
- **THEN** it plays without a request to the server or to the storage

#### Scenario: A kept file does not play

- **WHEN** the file on the device cannot be played, and there is a network
- **THEN** the moment plays from a fresh URL, and no failure is shown

#### Scenario: A person does not wait for the copy

- **WHEN** the person plays a moment that is not yet on the device, with a network
- **THEN** it streams, and the start does not wait for the whole file

### Requirement: Only the person asking restores the refresh allowance

An attempt begins when the person asks for playback, and only that restores
the allowance. Playback starting MUST NOT restore it — otherwise media that
plays and then fails would refill the allowance on every cycle and retry
without bound.

#### Scenario: Media that plays and then fails is bounded too

- **WHEN** the media starts producing output and then fails, repeatedly — a
  truncated or corrupt clip, or a connection lost mid-stream
- **THEN** the refreshes stay bounded exactly as they are for media that never
  played at all, because having played earns no further allowance

### Requirement: Asking again really tries again

When the person asks for playback after the media was reported unavailable,
the client SHALL make a genuine further attempt — from the device when the file is
there, else with a freshly signed URL — rather than replaying the element that failed.

A media element that has already failed does not load again by itself, so the player
would stay dead for as long as it is on screen.

#### Scenario: A second request recovers media that has become reachable

- **WHEN** the media was reported unavailable, the underlying cause is then
  resolved, and the person asks for playback again
- **THEN** playback succeeds

### Requirement: A further attempt has the same bound

The new attempt that a repeated request starts SHALL be bounded by the same
single refresh as the first attempt.

#### Scenario: A second request against still-broken media stays bounded

- **WHEN** the person asks again and the media is still unplayable
- **THEN** the client makes one further attempt with one refresh, and reports
  it unavailable again

### Requirement: Unavailable media is reported, never silently retried

When an attempt has spent its refresh and still cannot play, the client SHALL
leave the player in a non-playing state and tell the person the media is
unavailable, rather than continuing to retry in the background.

The message MUST be visible in whatever state the player is in when it gives
up. A player that fails while expanded, and whose only failure copy belongs to
its collapsed form, does not satisfy this.

#### Scenario: The player settles in a visible failed state

- **WHEN** an attempt ends without playable media
- **THEN** the player shows its playback-unavailable message and does not
  present itself as playing

#### Scenario: A video that fails after expanding still says so

- **WHEN** a video player has expanded into its frame and then gives up
- **THEN** the person is told the media is unavailable, rather than being left
  with a blank frame

#### Scenario: The moment is not on the device and there is no network

- **WHEN** the person plays a moment that is not on the device, and there is no network
- **THEN** the player says that this moment is not on the device and needs a connection
- **AND** the message for a broken recording is not shown

### Requirement: The audio waveform represents the whole clip

The waveform of an audio player SHALL represent every moment of the clip,
from its start to its end, within the player's visible width in every player
variant and at every width the player can be given. No part of the waveform
MAY be cut off by the player's bounds.

The played portion of the waveform SHALL advance in step with playback, so a
bar is shown as played when playback has reached the moment it represents.

#### Scenario: A loud moment late in the clip is visible

- **WHEN** a clip's loudest moment falls in its second half
- **THEN** the waveform shows that moment as a full-height bar, in both the
  feed and the word detail player

#### Scenario: A narrow screen thins the bars instead of cutting them

- **WHEN** the player is rendered narrower than its maximum width
- **THEN** every bar is still inside the player's visible width

### Requirement: The waveform is scaled to the clip's loudest moment

The bars SHALL be scaled so that the clip's loudest moment renders at full
height, and a single short transient MUST NOT reduce the rest of the clip to
a near-flat line.

#### Scenario: One transient does not flatten the speech

- **WHEN** a clip contains one short spike far louder than the rest of the
  recording
- **THEN** the rest of the recording still renders with visible variation in
  height rather than as a near-flat line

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
