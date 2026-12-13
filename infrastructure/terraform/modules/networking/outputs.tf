output "vpc_id" {
  description = "Selected VPC ID"
  value       = data.aws_vpc.selected.id
}

output "subnet_ids" {
  description = "Subnet IDs within the selected VPC"
  value       = data.aws_subnets.selected.ids
}

output "alb_security_group_id" {
  description = "Security group ID attached to Elastic Beanstalk ALBs"
  value       = aws_security_group.alb.id
}

output "ec2_security_group_id" {
  description = "Security group ID attached to Elastic Beanstalk EC2 instances"
  value       = aws_security_group.ec2.id
}
