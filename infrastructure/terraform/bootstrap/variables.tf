variable "aws_region" {
  description = "AWS region where the Terraform state backend will be created"
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Project prefix for naming bootstrap state resources"
  type        = string
  default     = "bluegreen-prod-app"
}

variable "state_bucket_name" {
  description = "Globally unique S3 bucket name for Terraform remote state (defaults to <project>-tfstate-<account_id>)"
  type        = string
  default     = ""
}

variable "lock_table_name" {
  description = "DynamoDB table name for Terraform state locking"
  type        = string
  default     = "bluegreen-prod-app-tf-locks"
}

variable "tags" {
  description = "Common tags applied to bootstrap resources"
  type        = map(string)
  default = {
    Project   = "BlueGreenCICD"
    ManagedBy = "Terraform-Bootstrap"
  }
}
