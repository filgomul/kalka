# Security

## Data

Kalka comes in two versions. The repository must never contain project data (addresses,
client or contractor names, contact details), account ids, tokens or the allow-listed
e-mail addresses. `*.csv`, `*.xlsx`, `.env`, `*.tfvars` and Terraform state are
gitignored.

- **Folder version** (GitHub Pages until the cut-over): static files, no server, no
  accounts. The data lives only in a synced folder on the studio's computers, opened
  through the File System Access API. Access control is whatever protects that folder.
- **Server version** (`acc`, `prod`): a Cloudflare Worker with a D1 database in the EU.
  Every request, the app's files included, passes Cloudflare Access first (one-time
  e-mail codes for an explicit allow-list kept in Cloudflare). The Worker checks Access's
  signed token again and refuses the API without it. Deleted records are only marked
  deleted and stay in the database until removed by hand (e.g. on an erasure request);
  D1 Time Travel keeps 7 days of history.

## Reporting

Report a vulnerability, or any real project or personal data that ended up in the
repository or its history, privately through GitHub's
["Report a vulnerability"](https://github.com/filgomul/kalka/security/advisories/new)
form. Please do not open a public pull request or discussion with the details.

Supported version: the latest `main` (GitHub Pages and `acc`) and what is approved to `prod`.
