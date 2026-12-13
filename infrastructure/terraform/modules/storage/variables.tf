variable "app_name" {
  description = "Application name prefix used for the artifacts S3 bucket"
  type        = string
}

variable "artifact_retention_days" {
  description = "Days to retain versioned deployment artifacts under releases/ before expiration"
  type        = number
  default     = 90
}

variable "force_destroy" {
  description = "Allow Terraform destroy to remove non-empty artifact bucket (keep false in production)"
  type        = bool
  default     = false
}

variable "tags" {
  description = "Resource tags"
  type        = map(string)
  default     = {}
}
