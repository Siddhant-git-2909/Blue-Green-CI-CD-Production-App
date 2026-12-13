variable "app_name" {
  description = "Application name prefix"
  type        = string
}

variable "environment_names" {
  description = "Map of slot name to Elastic Beanstalk environment name"
  type        = map(string)
}

variable "alert_email" {
  description = "Optional email address to subscribe to CloudWatch SNS alerts"
  type        = string
  default     = ""
}

variable "tags" {
  description = "Resource tags"
  type        = map(string)
  default     = {}
}
