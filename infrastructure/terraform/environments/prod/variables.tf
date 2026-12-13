variable "aws_region" {
  description = "AWS region for production infrastructure"
  type        = string
  default     = "us-east-1"
}

variable "app_name" {
  description = "Globally/account-unique name prefix for Elastic Beanstalk and S3 resources"
  type        = string
  default     = "bluegreen-prod-app"
}

variable "solution_stack_name" {
  description = "Optional Elastic Beanstalk Node.js platform solution stack override (auto-resolves latest AL2023 Node.js 20 when empty)"
  type        = string
  default     = ""
}

variable "instance_type" {
  description = "EC2 instance type for Blue and Green Elastic Beanstalk environments"
  type        = string
  default     = "t3.micro"
}

variable "min_instances" {
  description = "Minimum ASG instance count per environment"
  type        = number
  default     = 1
}

variable "max_instances" {
  description = "Maximum ASG instance count per environment"
  type        = number
  default     = 2
}

variable "vpc_id" {
  description = "Optional VPC ID (defaults to account default VPC)"
  type        = string
  default     = ""
}

variable "allowed_ingress_cidrs" {
  description = "CIDRs permitted to reach the ALBs on HTTP/HTTPS"
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "enable_https" {
  description = "Allow port 443 on the ALB security group when an ACM certificate is attached"
  type        = bool
  default     = false
}

variable "create_github_oidc_provider" {
  description = "Create the GitHub Actions OIDC identity provider in IAM"
  type        = bool
  default     = true
}

variable "existing_oidc_provider_arn" {
  description = "Existing GitHub OIDC provider ARN when create_github_oidc_provider is false"
  type        = string
  default     = ""
}

variable "github_org" {
  description = "GitHub organization or username owning the repository"
  type        = string
  default     = "your-github-username"
}

variable "github_repo" {
  description = "GitHub repository name allowed to assume the OIDC deployment role"
  type        = string
  default     = "Blue-Green-CI-CD-Production-App"
}

variable "bootstrap_artifact_path" {
  description = "Optional path to initial packaged ZIP for first-time Elastic Beanstalk creation"
  type        = string
  default     = ""
}

variable "metrics_auth_token" {
  description = "Bearer token protecting /metrics on public Elastic Beanstalk ALBs"
  type        = string
  default     = ""
  sensitive   = true
}

variable "alert_email" {
  description = "Optional email for CloudWatch SNS alarm notifications"
  type        = string
  default     = ""
}

variable "tags" {
  description = "Standard tags applied to all resources"
  type        = map(string)
  default = {
    Project     = "BlueGreenCICD"
    Environment = "Production"
    ManagedBy   = "Terraform"
  }
}
