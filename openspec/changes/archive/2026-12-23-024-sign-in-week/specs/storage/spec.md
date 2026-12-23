## ADDED Requirements

### Requirement: Sign-in lasts a week

The system SHALL, in the server version, keep a person signed in on a browser for 7 days
from entering the code, and then ask for a new one, however much they used it meanwhile.
"Wyloguj" ends the sign-in earlier.

#### Scenario: The next days

- **WHEN** a signed-in user opens Kalka in the same browser 2 days after entering the code
- **THEN** it opens without asking for an e-mail or a code

#### Scenario: After a week

- **WHEN** a user opens Kalka more than 7 days after entering the code
- **THEN** a new e-mail code is asked for

## MODIFIED Requirements

### Requirement: Sign-in

The system SHALL show the server version, its data and its API only to people who signed
in with an e-mail address on the environment's allow-list, by a one-time code sent to that
address. The sign-in page SHALL offer no other way to sign in.

#### Scenario: Allowed address

- **WHEN** a person whose address is on the allow-list opens the address, enters it and the code from the e-mail
- **THEN** the calendar opens with the environment's data, with no folder picker

#### Scenario: Address not on the list

- **WHEN** a person whose address is not on the allow-list enters it
- **THEN** no code lets them in and no page of Kalka or its data is shown

#### Scenario: API without sign-in

- **WHEN** a request reaches the API without a valid sign-in token
- **THEN** it is refused and nothing is read or written

#### Scenario: Sign-in page

- **WHEN** someone who is not signed in opens the address
- **THEN** the sign-in page shows the e-mail field and no "Sign in with: Cloudflare" button
