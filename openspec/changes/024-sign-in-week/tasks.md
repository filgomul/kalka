# Tasks

No pure logic changes, so no new `node --test` cases.

## 1. Infrastructure and docs

- [x] 1.1 `infra/env/main.tf`: `session_duration = "168h"`; `allowed_idps` with the one-time PIN provider's id only, looked up by type. Verify: `terraform -chdir=infra/env validate` passes; `plan` for `acc` changes only the Access application, in place
- [x] 1.2 `infra/README.md`: the two session lengths and where they are; offboarding is removing the address from `TF_ALLOWED_EMAILS` **and** revoking the person's session. `AGENTS.md`: the organisation settings are in Terraform. Verify: read through
- [x] 1.3 Set the global session to 168h. Verify: `cf zero-trust organization get` shows it and the other organisation settings are as before
- [x] 1.4 `infra/account/main.tf`: import the Zero Trust organisation and manage it, `session_duration = "168h"`. Verify: `terraform -chdir=infra/account validate` passes; `plan` shows 1 to import and no change to a setting's value

## 2. Verify

- [ ] 2.1 Verify in the running environment (`acc`, after merge): the sign-in page shows only the e-mail field; a code signs in; the new session expires 7 days later (`cf zero-trust access users <user-id>` active sessions). Then approve `prod` and check its sign-in page
