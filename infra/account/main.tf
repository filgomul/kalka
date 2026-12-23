# Account-wide: the one-time PIN login method (e-mail code) used by every Access app, and the
# Zero Trust organisation's settings.
# State key: account.tfstate. Bucket, key and endpoint come from -backend-config at init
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

variable "account_id" {
  type        = string
  description = "Cloudflare account id (TF_VAR_account_id)."
}

# Token from the CLOUDFLARE_API_TOKEN environment variable.
provider "cloudflare" {}

resource "cloudflare_zero_trust_access_identity_provider" "otp" {
  account_id = var.account_id
  name       = "One-time PIN"
  type       = "onetimepin"
  config     = {}
}

# The organisation was created by hand in the dashboard (README.md), so it is imported, not made.
import {
  to = cloudflare_zero_trust_organization.org
  id = var.account_id
}

# The values besides session_duration repeat what the organisation had, so nothing else changes.
# service_token_inactivity stays out while disabled (provider issue #7526).
resource "cloudflare_zero_trust_organization" "org" {
  account_id  = var.account_id
  auth_domain = "little-band-31ff.cloudflareaccess.com" # ACCESS_TEAM in wrangler.jsonc
  name        = "kalka-team"
  # the global session, as long as an app's (env/main.tf)
  session_duration                            = "168h"
  deny_unmatched_requests                     = false
  deny_unmatched_requests_exempted_zone_names = []
}
