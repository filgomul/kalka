## MODIFIED Requirements

### Requirement: Tasks tab filters

The system SHALL filter the tab by "Architekt", "Status projektu" and "Projekt", side by side, all kept in the URL so the view survives a refresh and can be bookmarked. "Architekt" offers "wszyscy architekci", the architects from `kalka.json` followed by assignees and reviewers no longer listed, and "nieprzypisane" last; it narrows "Do weryfikacji" to tasks whose assignee or reviewer is the picked architect and the other columns by the task's assignee. "nieprzypisane" keeps, in "Do weryfikacji", the tasks with neither an assignee nor a reviewer and, in the other columns, the tasks without an assignee. "Status projektu" has the choices and default of the calendar's status filter and narrows the tasks that have a project by that project's status. "Projekt" offers "wszystkie zadania", "z projektem" and "bez projektu"; "Status projektu" is disabled while "bez projektu" is chosen.

#### Scenario: One architect

- **WHEN** "Rysunki elewacji" is assigned to "Anna Nowak" in "Dom Lipowa", led by "Jan Kowalski", and the user picks "Anna Nowak"
- **THEN** "Rysunki elewacji" is shown
- **AND** tasks assigned to "Jan Kowalski" or to nobody are not

#### Scenario: Tasks to check

- **WHEN** "Rzut dachu" in "Do weryfikacji" is assigned to "Anna Nowak" and reviewed by "Jan Kowalski", and the user picks "Jan Kowalski"
- **THEN** "Rzut dachu" is shown in "Do weryfikacji"

#### Scenario: Tasks waiting for a check

- **WHEN** "Rzut dachu" in "Do weryfikacji" is assigned to "Anna Nowak" and reviewed by "Jan Kowalski", and the user picks "Anna Nowak"
- **THEN** "Rzut dachu" is shown in "Do weryfikacji"
- **AND** with "Piotr Zieliński", who is neither assignee nor reviewer, picked it is not shown

#### Scenario: Reviewer outside review

- **WHEN** "Rysunki elewacji" in "W trakcie" is assigned to "Anna Nowak" with "Jan Kowalski" as reviewer, and the user picks "Jan Kowalski"
- **THEN** "Rysunki elewacji" is not shown
- **AND** with "Anna Nowak" picked it is shown

#### Scenario: Back from review

- **WHEN** "Rzut dachu" in "Wykonane" is assigned to "Anna Nowak" and was reviewed by "Jan Kowalski", and the user picks "Jan Kowalski"
- **THEN** "Rzut dachu" is not shown
- **AND** with "Anna Nowak" picked it is shown

#### Scenario: Unassigned

- **WHEN** the user picks "nieprzypisane"
- **THEN** "Do zrobienia", "W trakcie" and "Wykonane" show only tasks without an assignee
- **AND** "Do weryfikacji" shows only tasks without an assignee and without a reviewer

#### Scenario: Unassigned in review with a reviewer

- **WHEN** "Rzut dachu" in "Do weryfikacji" has no assignee and is reviewed by "Jan Kowalski", and the user picks "nieprzypisane"
- **THEN** "Rzut dachu" is not shown
- **AND** with "Jan Kowalski" picked it is shown

#### Scenario: All architects

- **WHEN** the filter is "wszyscy architekci"
- **THEN** tasks of every assignee and tasks without one are shown

#### Scenario: Assignee no longer listed

- **WHEN** a task is assigned to "Piotr Zieliński", who is not in `kalka.json`
- **THEN** "Architekt" offers "Piotr Zieliński" after the listed architects and before "nieprzypisane"

#### Scenario: Reviewer no longer listed

- **WHEN** a task is reviewed by "Piotr Zieliński", who is not in `kalka.json`
- **THEN** "Architekt" offers "Piotr Zieliński" after the listed architects and before "nieprzypisane"

#### Scenario: Default status

- **WHEN** no project status is chosen
- **THEN** tasks of `aktywny` and `wstrzymany` projects are shown and those of `zakończony` projects are not

#### Scenario: With a project

- **WHEN** the user picks "z projektem" in "Projekt"
- **THEN** only tasks of a project are shown

#### Scenario: Without a project

- **WHEN** the user picks "bez projektu" in "Projekt"
- **THEN** only tasks without a project are shown and "Status projektu" is disabled

#### Scenario: Status leaves tasks without a project alone

- **WHEN** "Status projektu" is "zakończony" and "Projekt" is "wszystkie zadania"
- **THEN** tasks of `zakończony` projects and tasks without a project are shown

#### Scenario: Bookmark

- **WHEN** the user picks "Anna Nowak", bookmarks the page and opens the bookmark later
- **THEN** "Zadania" opens filtered to "Anna Nowak"

#### Scenario: Unassigned stays on the tab

- **WHEN** "Zadania" is filtered to "nieprzypisane" and the user clicks "Kalendarz"
- **THEN** the calendar opens with "wszyscy architekci"
