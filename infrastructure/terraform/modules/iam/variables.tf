variable "app_name" {
  description = "Application name prefix"
  type        = string
}

variable "artifacts_bucket_arn" {
  description = "ARN of the S3 bucket storing versioned Elastic Beanstalk deployment ZIPs"
  type        = string
}

variable "create_github_oidc_provider" {
  description = "Set false if your AWS account already has the GitHub Actions OIDC provider configured"
  type        = bool
  default     = true
}

variable "existing_oidc_provider_arn" {
  description = "Existing GitHub OIDC provider ARN if create_github_oidc_provider is false"
  type        = string
  default     = ""
}

variable "github_oidc_sub_patterns" {
  description = "Allowed GitHub OIDC sub claims (e.g., repo:org/repo:environment:production)"
  type        = list(string)
}

variable "tags" {
  description = "Resource tags"
  type        = map(string)
  default     = {}
}
