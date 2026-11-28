# Tasks

## 1. Filter

- [ ] 1.1 `src/tasks.ts` `filterTaskRows`: in "Do weryfikacji" a task passes the person filter when its assignee or its reviewer is the picked architect; with "nieprzypisane" it passes only with neither set. Other states keep the assignee-only rule. Update the doc comments of `filterTaskRows` and `TaskFilter`. `src/tasks.test.ts`: change "tasks: Unassigned" (a task in review with an assignee and no reviewer is no longer unassigned; one with neither is), change "tasks: Tasks to check" (the doer sees it too, a third architect does not), add "tasks: Tasks waiting for a check", "tasks: Back from review", "tasks: Unassigned in review with a reviewer"; "tasks: Reviewer outside review", "tasks: One architect" and "tasks: All architects" stay green. Made-up names only. Verify: `pnpm test` green

## 2. Docs

- [ ] 2.1 `AGENTS.md`: the **tasks** line says the "Zadania" filter goes by assignee, and "Do weryfikacji" by assignee or reviewer, instead of "by reviewer instead". Verify: `git diff AGENTS.md` shows only that line

## 3. Verify

- [ ] 3.1 `pnpm test` and `pnpm build` are green; `openspec validate --all --strict` passes
- [ ] 3.2 Verify in the running dev environment (`pnpm dev`, Chrome or Edge, `?demo` or a scratch data folder outside the repo, made-up data only): pick the assignee of a task in "Do weryfikacji" and see it there; pick its reviewer and see it there; pick a third architect and don't; the same task in "W trakcie" with a reviewer set shows only for its assignee; "nieprzypisane" hides a task in review that has a reviewer; the building of the week counts the same tasks as before for each architect
