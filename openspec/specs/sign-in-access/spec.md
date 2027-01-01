# sign-in-access Specification

## Purpose

Says who can get a link to sign in while Vocabu is open only to invited people, and what a
person sees when they cannot.

## Requirements

### Requirement: A sign-in link goes only to a known or invited address

The server SHALL send a sign-in link only when the address has an account or is on the list
of invited addresses of the stage. The comparison MUST ignore the case of the letters and the
spaces around the address. For each other address the server MUST send no email and MUST make
no token for a sign-in. The limit on requests counts a refused request as it counts each
other request.

#### Scenario: A person with an account

- **WHEN** a person who has an account asks for a link, and their address is not on the list
- **THEN** the link is sent

#### Scenario: An invited person without an account

- **WHEN** a person whose address is on the list asks for a link for the first time
- **THEN** the link is sent, and the account is made when they open it

#### Scenario: An address written in another case

- **WHEN** the list holds `mira@example.com` and a person asks for a link as
  ` Mira@Example.com `
- **THEN** the link is sent

#### Scenario: An address that is not invited

- **WHEN** a person without an account, whose address is not on the list, asks for a link
- **THEN** no email is sent and no account is made

#### Scenario: Too many requests

- **WHEN** the limit on requests is reached for an address that is not invited
- **THEN** the answer is "too many requests", and it does not say if the address is known

### Requirement: A refused person gets an honest answer

The landing and the sign-in screen SHALL tell a refused person, in the language of the
screen, that Vocabu is by invitation for now. After a refused request they MUST NOT show
the "check your inbox" state, and the installed app MUST NOT show it at its next launch
when this refusal was the last answer. They MUST show this
message only for the refusal of this rule.

#### Scenario: The landing

- **WHEN** a person who is not invited sends their address in the form of the landing
- **THEN** the form stays, and a message says that Vocabu is by invitation for now

#### Scenario: The sign-in screen

- **WHEN** a person who is not invited sends their address on the sign-in screen
- **THEN** the form stays, and the same message appears

#### Scenario: The installed app is opened again after a refusal

- **WHEN** a person who was refused in the installed app closes it and opens it again
- **THEN** the sign-in form appears, and the app does not ask for a code

#### Scenario: A second request is refused

- **WHEN** a person who got a link asks for another one, and that request is refused
- **THEN** the form comes back with the message, and the "check your inbox" state goes

#### Scenario: Another kind of refusal

- **WHEN** the request for a link gets the status 403 for a reason that is not this rule
- **THEN** the general message about a failed request appears, and not the message about
  invitations

### Requirement: The owner can open sign-in for everybody

The list SHALL accept one value that means "each address is invited". With that value the
server MUST send a link to each address.

#### Scenario: Sign-in is open

- **WHEN** the list holds the value for open sign-in, and a person without an account asks
  for a link
- **THEN** the link is sent

### Requirement: Production does not run without a decision about the list

A production build SHALL fail when the list is not set. A stage without the setting that is
not production SHALL send a link to each address.

#### Scenario: A production build without the setting

- **WHEN** the production build starts and the list is not set
- **THEN** the build fails with a message that names the setting, and the version that runs
  stays in place

#### Scenario: A local stage without the setting

- **WHEN** a person asks for a link on the local stage, where the list is not set
- **THEN** the link is sent

### Requirement: An opened link makes an account only for an invited address

When a sign-in link is opened for an address that has no account, the server SHALL make the
account only when the address is on the list of invited addresses at that moment. In the
other case it MUST make no account and no session, and the sign-in screen MUST say that
Vocabu is by invitation for now.

#### Scenario: The address left the list before the link was opened

- **WHEN** a person without an account opens a valid link, and their address is no longer on
  the list
- **THEN** no account is made, and the sign-in screen says that Vocabu is by invitation for
  now

#### Scenario: A person with an account opens a link

- **WHEN** a person who has an account opens a valid link, and their address is not on the
  list
- **THEN** they are signed in

### Requirement: The list accepts the usual ways to separate addresses

The list of invited addresses SHALL be read with commas, semicolons, spaces and new lines as
separators between addresses. The star MUST invite each address only when it is the whole
value.

#### Scenario: A star between addresses

- **WHEN** the list holds a star and an address, and another person asks for a link
- **THEN** no link is sent

#### Scenario: One address on each line

- **WHEN** the list holds two addresses, each on its own line, and the second person asks for
  a link
- **THEN** the link is sent
