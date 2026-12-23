# One environment (acc or prod): D1 database plus the Access app that protects the Worker.
# State key: <env>.tfstate. Bucket, key and endpoint come from -backend-config at init
# (the account id must not be in the repo); credentials from AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY.

terraform {
  required_version = ">= 1.10"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.30"
    }
  }

  backend "s3" {
    region                      = "auto"
    skip_credentials_validation = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
    use_path_style              = true
    use_lockfile                = true
  }
}

variable "env" {
  type        = string
  description = "Environment: acc or prod."

  validation {
    condition     = contains(["acc", "prod"], var.env)
    error_message = "env must be acc or prod."
  }
}

variable "account_id" {
  type        = string
  description = "Cloudflare account id (TF_VAR_account_id)."
}

variable "allowed_emails" {
  type        = list(string)
  sensitive   = true
  description = "E-mails allowed to sign in. Explicit addresses only (TF_VAR_allowed_emails, a JSON list)."
}

variable "protect_worker" {
  type        = bool
  default     = true
  description = "Create the Access app. Set false while bootstrapping, before the Worker exists."
}

# Token from the CLOUDFLARE_API_TOKEN environment variable.
provider "cloudflare" {}

resource "cloudflare_d1_database" "db" {
  account_id   = var.account_id
  name         = "kalka-${var.env}"
  jurisdiction = "eu"

  # Without this block the provider shows a perpetual diff (provider issue #7522).
  read_replication = { mode = "disabled" }

  lifecycle {
    prevent_destroy = true
  }
}

# Access wants the Worker's immutable id (its "tag"), not the script name, and the singular
# cloudflare_workers_script data source does not expose it; the list one does.
data "cloudflare_workers_scripts" "all" {
  count      = var.protect_worker ? 1 : 0
  account_id = var.account_id
}

locals {
  # prod is plain "kalka", so its address is kalka.<subdomain>.workers.dev; same as wrangler.jsonc
  worker     = var.env == "prod" ? "kalka" : "kalka-${var.env}"
  worker_tag = var.protect_worker ? one([for s in data.cloudflare_workers_scripts.all[0].result : s.tag if s.id == local.worker]) : null
}

resource "cloudflare_zero_trust_access_policy" "allow" {
  count      = var.protect_worker ? 1 : 0
  account_id = var.account_id
  name       = "kalka-${var.env}-allow"
  decision   = "allow"
  include    = [for e in var.allowed_emails : { email = { email = e } }]
}

# The login methods of the account (infra/account manages the one-time PIN).
data "cloudflare_zero_trust_access_identity_providers" "all" {
  count      = var.protect_worker ? 1 : 0
  account_id = var.account_id
}

resource "cloudflare_zero_trust_access_application" "worker" {
  count      = var.protect_worker ? 1 : 0
  account_id = var.account_id
  name       = "kalka-${var.env}"
  type       = "self_hosted"
  # a week; the global session (dashboard, see README.md) is set to the same
  session_duration = "168h"
  # the e-mail code only: hides "Sign in with: Cloudflare", which new accounts get by default
  allowed_idps = [for p in data.cloudflare_zero_trust_access_identity_providers.all[0].result : p.id if p.type == "onetimepin"]
  destinations = [{ type = "worker", worker_id = local.worker_tag }]
  policies     = [{ id = cloudflare_zero_trust_access_policy.allow[0].id, precedence = 1 }]

  lifecycle {
    precondition {
      condition     = local.worker_tag != null
      error_message = "Worker ${local.worker} not found: run wrangler deploy --env ${var.env} first, or apply with -var protect_worker=false."
    }
    # an empty list would mean every login method
    precondition {
      condition     = anytrue([for p in data.cloudflare_zero_trust_access_identity_providers.all[0].result : p.type == "onetimepin"])
      error_message = "No one-time PIN login method: apply infra/account first."
    }
  }
}

output "d1_id" {
  value = cloudflare_d1_database.db.id
}

# The Worker checks Access's token against it: put into wrangler.jsonc, env.<env>.vars.ACCESS_AUD.
output "access_aud" {
  value = one(cloudflare_zero_trust_access_application.worker[*].aud)
}
