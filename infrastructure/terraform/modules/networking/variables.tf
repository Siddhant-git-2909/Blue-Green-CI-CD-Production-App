variable "app_name" {
  description = "Application name prefix"
  type        = string
}

variable "vpc_id" {
  description = "Optional VPC ID; leaves empty to use the AWS account default VPC (cost-conscious)"
  type        = string
  default     = ""
}

variable "app_port" {
  description = "Listening port of the Node.js application"
  type        = number
  default     = 8080
}

variable "instance_type" {
  description = "EC2 instance type used to filter out Availability Zones that lack capacity/offerings (e.g., us-east-1e for t3.micro)"
  type        = string
  default     = "t3.micro"
}

variable "allowed_ingress_cidrs" {
  description = "CIDR blocks permitted to access the Application Load Balancer"
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "enable_https" {
  description = "Whether to allow inbound HTTPS (443) on the ALB security group"
  type        = bool
  default     = false
}

variable "tags" {
  description = "Resource tags"
  type        = map(string)
  default     = {}
}
