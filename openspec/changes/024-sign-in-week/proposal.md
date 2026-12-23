# Proposal

## Why

Studio staff are asked for a new e-mail code every day, often in the middle of work: the
Access session is 24 hours from signing in and does not renew with use. The sign-in page
also offers "Sign in with: Cloudflare", which only members of the Cloudflare account can
use.

## What Changes

- A sign-in lasts **7 days** instead of 24 hours, on `acc` and `prod`.
- The sign-in page offers **only the e-mail code**.
- A session already open keeps its 24 hours; the 7 days apply from the next sign-in.
- Trade-off: a lost computer or a person who left stays signed in for up to 7 days
  unless their session is revoked. `infra/README.md` gets the revoke step.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `storage`: the sign-in requirement says the code is the only way in; ADDED requirement
  for how long a sign-in lasts.

## Impact

- Code: `infra/env/main.tf` (`session_duration`, `allowed_idps`), `infra/account/main.tf`
  (the Zero Trust organisation, imported, for its global session), `infra/README.md`,
  `AGENTS.md`. No app or Worker change.
- The global session is account-wide: it was set to 7 days by hand when this change was
  approved, so it is already in effect, and Terraform keeps it from the next release.
- Release: `acc` on merge (with the account-wide part), `prod` after approval.
