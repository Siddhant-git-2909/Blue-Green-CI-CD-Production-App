variable "app_name" {
  description = "Elastic Beanstalk application name"
  type        = string
}

variable "solution_stack_name" {
  description = "Optional Elastic Beanstalk solution stack name override (auto-resolves latest AL2023 Node.js 20 when empty)"
  type        = string
  default     = ""
}

variable "instance_type" {
  description = "EC2 instance type for both Blue and Green environments"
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

variable "app_port" {
  description = "Application listening port"
  type        = number
  default     = 8080
}

variable "log_retention_days" {
  description = "CloudWatch Logs retention period in days"
  type        = number
  default     = 14
}

variable "vpc_id" {
  description = "VPC ID for Elastic Beanstalk environments"
  type        = string
}

variable "subnet_ids" {
  description = "Subnet IDs for ALB and EC2 instances"
  type        = list(string)
}

variable "alb_security_group_id" {
  description = "Security group ID for the ALBs"
  type        = string
}

variable "ec2_security_group_id" {
  description = "Security group ID for EC2 instances"
  type        = string
}

variable "eb_ec2_instance_profile_name" {
  description = "IAM instance profile name for EB EC2 instances"
  type        = string
}

variable "eb_service_role_name" {
  description = "IAM service role name for Elastic Beanstalk"
  type        = string
}

variable "eb_service_role_arn" {
  description = "IAM service role ARN for application version lifecycle"
  type        = string
}

variable "artifacts_bucket_id" {
  description = "S3 bucket ID for deployment artifacts"
  type        = string
}

variable "bootstrap_artifact_path" {
  description = "Optional local path to an initial ZIP package for Terraform bootstrap"
  type        = string
  default     = ""
}

variable "metrics_auth_token" {
  description = "Optional bearer token protecting /metrics on public EB ALBs"
  type        = string
  default     = ""
  sensitive   = true
}

variable "tags" {
  description = "Resource tags"
  type        = map(string)
  default     = {}
}
