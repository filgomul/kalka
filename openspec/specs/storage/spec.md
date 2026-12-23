# storage Specification

## Purpose

Keeps all Kalka data as files in a folder the studio chooses in shared, synced storage, so
nothing leaves the studio's computers and no server is needed.

## Requirements

### Requirement: Choose data folder

The system SHALL let the user pick the Kalka data folder with the browser's directory
picker, with read and write access, and remember the choice on that computer. The start
screen also offers a "Wersja demo" link (see the demo spec).

#### Scenario: First use

- **WHEN** the app opens on a computer that has no remembered folder and the user clicks "Wybierz folder Kalka"
- **THEN** the browser's directory picker opens
- **AND** after a folder is picked the app remembers it and shows the calendar

#### Scenario: Demo link on the start screen

- **WHEN** the app opens on a computer that has no remembered folder
- **THEN** the start screen shows "Wybierz folder Kalka" and, below it, a "Wersja demo" link

### Requirement: Reopen data folder

The system SHALL reopen the remembered folder on later visits without showing the directory picker again: straight away when the browser still grants read and write access to it, otherwise after a single click.

#### Scenario: Returning user

- **WHEN** the app opens on a computer with a remembered folder and the browser did not keep access to it
- **THEN** it shows one button "Otwórz folder Kalka"
- **AND** clicking it asks the browser for permission (if needed) and then shows the calendar

#### Scenario: Access kept by the browser

- **WHEN** the user earlier chose "Allow on every visit" in the browser's permission prompt and then refreshes the page
- **THEN** the app shows the page it was on without any click
- **AND** the "Otwórz folder Kalka" and "Wybierz folder Kalka" buttons do not flash up while the app checks

#### Scenario: Folder no longer available

- **WHEN** the remembered folder cannot be opened (moved, deleted, permission denied)
- **THEN** the app explains this in Polish and offers "Wybierz folder Kalka" again

### Requirement: Remembered folder does not answer

The system SHALL stop waiting when reading the remembered folder takes longer than 5 seconds, at startup or after "Otwórz folder Kalka" (counted from the end of the browser's permission prompt), explain in Polish that the folder does not answer and that file sync should be checked, and offer "Wybierz folder Kalka". If the read still finishes before the user clicks that button, the system SHALL open with that data. Saves, refreshes and reading a newly picked folder have no limit.

#### Scenario: Sync does not answer

- **WHEN** the app opens on a computer whose browser kept access to the remembered folder, and reading the folder has not finished after 5 seconds (for example the sync is paused or the files are cloud-only)
- **THEN** "Wczytywanie…" is replaced by "Folder Kalka nie odpowiada. Sprawdź, czy synchronizacja plików działa, albo wybierz folder ponownie."
- **AND** the "Wybierz folder Kalka" button is shown

#### Scenario: Sync does not answer after "Otwórz folder Kalka"

- **WHEN** the browser did not keep access, the user clicks "Otwórz folder Kalka" and allows access, and reading the folder has not finished 5 seconds after that
- **THEN** the same message and the "Wybierz folder Kalka" button are shown instead of the disabled "Otwórz folder Kalka"
- **AND** time the user spends on the browser's permission prompt does not count towards the 5 seconds

#### Scenario: Picking the folder again

- **WHEN** the message is shown and the user clicks "Wybierz folder Kalka" and picks a folder that answers
- **THEN** the app remembers the new folder and shows the calendar
- **AND** no file in either folder is changed by the read that timed out

#### Scenario: Folder answers late

- **WHEN** the message is shown and the stuck read finishes before the user clicks "Wybierz folder Kalka"
- **THEN** the app shows the page it was on with the folder's data, as on a normal start

#### Scenario: Late answer after a click

- **WHEN** the user clicked "Wybierz folder Kalka" and the stuck read finishes afterwards
- **THEN** its data is not shown; the app keeps the folder the user picks

#### Scenario: Slow but healthy folder

- **WHEN** reading the remembered folder finishes within 5 seconds
- **THEN** the app opens as before and no message is shown

#### Scenario: Saving is not limited

- **WHEN** the app is open and a save or "Odśwież" takes longer than 5 seconds
- **THEN** the app keeps waiting for it as before

### Requirement: Unsupported browser

The system SHALL tell the user, in Polish, that Kalka needs Chrome or Edge when the browser has no directory picker, instead of failing silently, and offer the demo there.

#### Scenario: Firefox

- **WHEN** the app opens without `demo` in the address in a browser without `showDirectoryPicker`
- **THEN** it shows a message naming Chrome and Edge and a "Wersja demo" link, and no other controls

### Requirement: Folder layout

The system SHALL keep settings in `kalka.json`, one file per project in `projekty/<id>.json`, one file per task in `zadania/<id>.json`, one file per leave in `urlopy/<id>.json` and one file per meeting in `spotkania/<id>.json`, creating the file and the folders when they are missing.

#### Scenario: Empty folder chosen

- **WHEN** the picked folder has no `kalka.json`
- **THEN** the app creates `kalka.json` with `{ "schema": 1, "architects": [] }` and empty `projekty/`, `zadania/`, `urlopy/` and `spotkania/` folders
- **AND** shows an empty calendar

#### Scenario: Folder from before tasks

- **WHEN** the picked folder has `kalka.json` and `projekty/` but no `zadania/`
- **THEN** the app creates an empty `zadania/` folder and leaves the other files as they are

#### Scenario: Folder from before leaves

- **WHEN** the picked folder has `kalka.json`, `projekty/` and `zadania/` but no `urlopy/`
- **THEN** the app creates an empty `urlopy/` folder and leaves the other files as they are

#### Scenario: Folder from before meetings

- **WHEN** the picked folder has `kalka.json`, `projekty/`, `zadania/` and `urlopy/` but no `spotkania/`
- **THEN** the app creates an empty `spotkania/` folder and leaves the other files as they are

### Requirement: Read all projects

The system SHALL read every `projekty/*.json` file when the folder is opened and whenever the user refreshes, and report unreadable files without hiding the others, in a notice shown under the header on every tab.

#### Scenario: One broken file

- **WHEN** one project file is not valid JSON or has no `id`
- **THEN** the other projects are listed
- **AND** a notice names the broken file

#### Scenario: Notice on the start view

- **WHEN** a project file is broken and the app opens on "Kalendarz"
- **THEN** the calendar shows the notice naming the file
- **AND** "Projekty", "Terminy", "Spotkania" and "Urlopy" show it too

### Requirement: Save with conflict check

The system SHALL write a project to its own file and refuse to overwrite a file that changed since the project was loaded.

#### Scenario: Normal save

- **WHEN** the user saves a project whose file still has the `updatedAt` that was loaded
- **THEN** the file is written with the new values and a new `updatedAt`
- **AND** the list shows the new values

#### Scenario: Someone else saved first

- **WHEN** the user saves a project but the file on disk has a different `updatedAt` than the one loaded
- **THEN** nothing is written
- **AND** the form shows "Ktoś inny zapisał ten projekt w międzyczasie. Odśwież i wprowadź zmiany ponownie."

### Requirement: Duplicate ids

The system SHALL show every file that shares an id with another file (for example a sync conflict copy) and mark them, rather than silently picking one.

#### Scenario: Sync conflict copy

- **WHEN** `projekty/` holds two files with the same `id`
- **THEN** both appear in the list with a "konflikt synchronizacji" badge and their file names
- **AND** the app deletes neither; the user removes the unwanted copy in the synced folder

### Requirement: Read all tasks

The system SHALL read every `zadania/*.json` file whenever it reads the projects, and report unreadable task files in the same notice as unreadable project files without hiding the other tasks. A task file without `projectId` is a task without a project, not a broken file.

#### Scenario: One broken task file

- **WHEN** one task file is not valid JSON or has no `id`
- **THEN** the other tasks are shown
- **AND** the notice names `zadania/` and the broken file

#### Scenario: Task without a project

- **WHEN** a task file has an `id` and no `projectId`
- **THEN** the task is read as a task without a project and the notice does not name it

#### Scenario: Refresh

- **WHEN** another person added a task and the user clicks "Odśwież" in the project list
- **THEN** the new task shows on its project's board

### Requirement: Read all leaves

The system SHALL read every `urlopy/*.json` file whenever it reads the projects, and report unreadable leave files in the same notice as unreadable project and task files without hiding the other leaves.

#### Scenario: One broken leave file

- **WHEN** one leave file is not valid JSON
- **THEN** the other leaves are listed
- **AND** the notice names `urlopy/` and the broken file

#### Scenario: Refresh

- **WHEN** another person added a leave and the user clicks "Odśwież" in the project list
- **THEN** the new leave shows in "Urlopy" and in the calendar

### Requirement: Read all meetings

The system SHALL read every `spotkania/*.json` file whenever it reads the projects, and report unreadable meeting files in the same notice as unreadable project, task and leave files without hiding the other meetings.

#### Scenario: One broken meeting file

- **WHEN** one meeting file is not valid JSON
- **THEN** the other meetings are listed
- **AND** the notice names `spotkania/` and the broken file

#### Scenario: Refresh

- **WHEN** another person added a meeting and the user clicks "Odśwież" in the project list
- **THEN** the new meeting shows in "Spotkania", on its project's page and in the calendar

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
meetings from the server when it opens and whenever it refreshes. The server returns every
record in the form the app reads it (older project records already converted, missing
fields filled in), so a broken record or two records sharing an id cannot reach the app;
those checks remain for the folder version.

#### Scenario: Normal read

- **WHEN** a signed-in user opens the server version
- **THEN** the calendar shows every project, task, leave and meeting stored on the server, and the architects in the order they were set

#### Scenario: Broken record

- **WHEN** a save would leave a project record on the server that the app cannot read
- **THEN** the server refuses that save, so the broken-files notice never names a record on the server

#### Scenario: Field the app does not know

- **WHEN** a record was saved with a field the app does not use (for example `"kolor": "zielony"` in a project)
- **THEN** the record reads back without that field and with all its other values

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

### Requirement: Server refuses a record it cannot store

The system SHALL, in the server version, refuse a save whose record the app could not read
back, and store nothing for it: a record without an `id`, an `id` that does not match the
file name (`<id>.json`), a field of the wrong type (for example a title that is not text),
a leave without an architect or with bad dates, a meeting without a valid date, or a task
or meeting pointing at a project the server has never had (a deleted project still counts).

#### Scenario: Task pointing at an unknown project

- **WHEN** a save of task `t1` arrives with a `projectId` no project on the server has
- **THEN** the save is refused as a bad request and no task `t1` is stored

#### Scenario: Id does not match the file name

- **WHEN** a save to `zadania/t1.json` carries `"id": "t2"`
- **THEN** the save is refused and neither `t1` nor `t2` changes

### Requirement: Architect links on the server

The system SHALL, in the server version, link a project's lead architect, a task's
assignee and reviewer, and a meeting's and a leave's architect to an architect known to
the server, and refuse a save that names any other architect. Architects no longer listed
in the settings but still named in records stay known, so their records can be saved; they
are not offered as listed architects.

#### Scenario: Unknown architect

- **WHEN** a save of a task names "Zofia Nieznana" as its assignee and the server knows no architect of that name
- **THEN** the save is refused as a bad request and the task is not changed

#### Scenario: Architect no longer listed

- **WHEN** "Adam Dawny" leads project "Dom pod Lipami" on the server but is not among the listed architects, and the user edits that project's title
- **THEN** the save succeeds, the project still shows "Adam Dawny" as its lead architect, and "Adam Dawny" is not among the listed architects

#### Scenario: Nobody assigned

- **WHEN** a task with no assignee and no reviewer is saved
- **THEN** it is stored and reads back with both empty

### Requirement: Project and its milestones saved together

The system SHALL, in the server version, store a project's fields and its whole list of
milestones in one step: a save either stores both, with the milestones in the order sent,
or, when refused (a conflict or a bad record), changes neither.

#### Scenario: Milestones reordered

- **WHEN** the user moves "PB do urzędu" before "akceptacja koncepcji" in project "Dom pod Lipami" and nobody changed the project meanwhile
- **THEN** after a refresh the milestones show in the new order with their dates and flags

#### Scenario: Conflicting milestone change

- **WHEN** two people change milestones of the same project, both having read the same version
- **THEN** exactly one person's milestones are kept, complete, and the other sees "Ktoś inny zapisał ten projekt w międzyczasie. Odśwież i wprowadź zmiany ponownie."

### Requirement: Deleting a project keeps its tasks and meetings

The system SHALL, when a project is deleted on the server, keep its tasks and meetings;
the app shows them as having no project, as it does in the folder version when a project
file is removed.

#### Scenario: Project with tasks deleted

- **WHEN** project "Dom pod Lipami" with two tasks and one meeting is deleted on the server
- **THEN** the project no longer shows, the two tasks show in "Zadania" without a project, and the meeting shows in "Spotkania" without a project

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
