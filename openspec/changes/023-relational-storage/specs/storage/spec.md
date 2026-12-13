# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
