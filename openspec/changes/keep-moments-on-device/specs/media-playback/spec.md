## MODIFIED Requirements

### Requirement: A playback attempt refreshes its URL at most once

A moment on the device SHALL play from there. Another moment plays from a signed URL,
which can expire. After the first failure of an attempt the client SHALL make one further
try, with a fresh URL. A second failure within the same attempt SHALL NOT cause another try: the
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

### Requirement: Asking again really tries again

When the person asks for playback after the media was reported unavailable,
the client SHALL make a genuine further attempt — from the device when the file is
there, else with a freshly signed URL — rather than replaying the element that failed.

This is a requirement and not an implementation detail because a media element
that has already failed will not reload on its own: handed back to it, a
request to play is refused without any new attempt being made, and the player
stays dead for as long as it is on screen.

#### Scenario: A second request recovers media that has become reachable

- **WHEN** the media was reported unavailable, the underlying cause is then
  resolved, and the person asks for playback again
- **THEN** playback succeeds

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
