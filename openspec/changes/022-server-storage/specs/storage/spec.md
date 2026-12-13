## ADDED Requirements

### Requirement: Two versions

The system SHALL come in two versions built from the same code: the folder version
(GitHub Pages, the data folder as today) and the server version (behind sign-in, data on
the server). Requirements that mention the data folder, the folder picker or the browser's
permission prompts apply to the folder version only. The demo (`?demo`) works the same in
both.

#### Scenario: Folder version unchanged

- **WHEN** someone opens the folder version
- **THEN** it behaves as before this change: folder picker, remembered folder, demo link

#### Scenario: Demo in the server version

- **WHEN** a signed-in user opens the server version with `?demo`
- **THEN** the calendar shows the demo data in memory and nothing on the server changes

### Requirement: Sign-in

The system SHALL show the server version, its data and its API only to people who signed
in with an e-mail address on the environment's allow-list, by a one-time code sent to that
address.

#### Scenario: Allowed address

- **WHEN** a person whose address is on the allow-list opens the address, enters it and the code from the e-mail
- **THEN** the calendar opens with the environment's data, with no folder picker

#### Scenario: Address not on the list

- **WHEN** a person whose address is not on the allow-list enters it
- **THEN** no code lets them in and no page of Kalka or its data is shown

#### Scenario: API without sign-in

- **WHEN** a request reaches the API without a valid sign-in token
- **THEN** it is refused and nothing is read or written

### Requirement: Signed-in header

The system SHALL show, in the server version, the signed-in e-mail where the folder name
goes, and a "Wyloguj" link that ends the session.

#### Scenario: Log out

- **WHEN** the user clicks "Wyloguj"
- **THEN** the session ends and opening Kalka again asks for an e-mail code

### Requirement: Staging banner

The system SHALL show, on every tab of the `acc` environment, a banner under the header:
"Środowisko testowe - zmyślone dane, mogą zniknąć przy następnym wydaniu." and SHALL NOT
show it in `prod`.

#### Scenario: acc

- **WHEN** a signed-in user opens `acc`
- **THEN** the banner is shown on every tab

### Requirement: Read from the server

The system SHALL read, in the server version, the settings, projects, tasks, leaves and
meetings from the server when it opens and whenever it refreshes, with the same checks as
the folder version: broken records named in the notice, records sharing an id marked,
older project records converted.

#### Scenario: Broken record

- **WHEN** one project record on the server is not valid JSON
- **THEN** the other projects are listed and the notice names `projekty/` and the record's file name

### Requirement: Save on the server with conflict check

The system SHALL, in the server version, save and delete projects, tasks, leaves and
meetings on the server and refuse, atomically, a save or delete whose record changed since
it was read, with the same messages as the folder version. A deleted record is no longer
shown but is kept on the server.

#### Scenario: Normal save

- **WHEN** the user saves a project nobody changed since it was read
- **THEN** it is saved and the list shows the new values

#### Scenario: Two saves at once

- **WHEN** two people save the same project, both having read the same version
- **THEN** exactly one save is kept and the other person sees "Ktoś inny zapisał ten projekt w międzyczasie. Odśwież i wprowadź zmiany ponownie."

#### Scenario: Delete

- **WHEN** the user deletes a task nobody changed since it was read
- **THEN** the task disappears from the board and from "Zadania", also after a refresh

### Requirement: Session expired

The system SHALL, in the server version, tell the user in Polish when the sign-in session
has ended or the server cannot be reached, instead of failing silently, and SHALL keep
whatever is typed into an open form so the user can sign in again and save it.

#### Scenario: Session ended during work

- **WHEN** the session ended while the app was open and the user saves a project
- **THEN** the form stays filled in and shows "Sesja wygasła albo serwer nie odpowiada. Zaloguj się ponownie i zapisz jeszcze raz." with a link "Zaloguj się w nowej karcie"
- **AND** after signing in in the new tab, "Zapisz" in the form saves the project

#### Scenario: Session ended before opening

- **WHEN** the app opens and the server answers that the session ended
- **THEN** the app shows the same message with a button "Odśwież stronę"
