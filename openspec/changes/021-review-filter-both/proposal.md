## Why

In the "Zadania" tab, the "Architekt" filter narrows "Do weryfikacji" by the task's
reviewer only. Pick the architect who did a task and that task disappears from "Do weryfikacji"
while it waits for a check, then comes back in "Wykonane". The person who did the work can't
see what of theirs is waiting for a check, and a studio user took this for a bug ("my task
vanished"). The filter should show a task in review to both people involved: the one who did
it and the one who checks it.

## What Changes

- With an architect picked in "Architekt", "Do weryfikacji" shows a task when that architect
  is its assignee **or** its reviewer.
- "nieprzypisane" in "Do weryfikacji" keeps tasks with neither an assignee nor a reviewer.
- "Do zrobienia", "W trakcie" and "Wykonane" still go by the assignee only; a reviewer kept on
  a task after a failed check does not make it show there.
- The building of the week is unchanged: it counts done tasks, and they already go by the
  assignee, so the floor goes to whoever did the task, not to whoever checked it.
- The list of architects in "Architekt" is unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tasks`: "Tasks tab filters" narrows "Do weryfikacji" by assignee or reviewer

## Impact

- Specs: `tasks` (MODIFIED: Tasks tab filters)
- Code: `src/tasks.ts` (`filterTaskRows`), its doc comment; `src/demo.ts` only if the demo has
  no task in review with a different assignee and reviewer
- Tests: `src/tasks.test.ts`
- Docs: `AGENTS.md` (the **tasks** line says the filter goes by assignee, "Do weryfikacji" by reviewer)
- No new dependency, no change to task files, URL or the `Architekt` choices

## Decisions

Settled with the engineer on 2026-11-28:

1. **Origin.** The Trello card asked for a floor for the doer of a verified task. Code already
   counts done tasks by assignee, so the card became this filter improvement.
2. **Only "Do weryfikacji" changes.** Other columns keep the assignee-only rule.

Assumed, to confirm in review:

3. **"nieprzypisane" in "Do weryfikacji"** means no assignee and no reviewer. A task in
   review normally has a reviewer, so such a task is rare (old files only).
