# sign-in-access Specification

## Purpose

Says who can get a link to sign in while Vocabu is open only to invited people, and what a
person sees when they cannot.

## Requirements

### Requirement: A sign-in link goes only to a known or invited address

The server SHALL send a sign-in link only when the address has an account or is on the list
of invited addresses of the stage. The comparison MUST ignore the case of the letters and the
spaces around the address. For each other address the server MUST send no email and MUST keep
no record of the request.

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

### Requirement: A refused person gets an honest answer

The landing and the sign-in screen SHALL tell a refused person, in the language of the
screen, that Vocabu is by invitation for now. They MUST NOT show the "check your inbox"
state.

#### Scenario: The landing

- **WHEN** a person who is not invited sends their address in the form of the landing
- **THEN** the form stays, and a message says that Vocabu is by invitation for now

#### Scenario: The sign-in screen

- **WHEN** a person who is not invited sends their address on the sign-in screen
- **THEN** the form stays, and the same message appears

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
