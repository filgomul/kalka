# Account-wide: the one-time PIN login method (e-mail code) used by every Access app.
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
