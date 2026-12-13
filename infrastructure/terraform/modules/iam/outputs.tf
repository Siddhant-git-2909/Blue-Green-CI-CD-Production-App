output "eb_ec2_role_arn" {
  description = "ARN of the Elastic Beanstalk EC2 IAM role"
  value       = aws_iam_role.eb_ec2.arn
}

output "eb_ec2_instance_profile_name" {
  description = "Name of the Elastic Beanstalk EC2 instance profile"
  value       = aws_iam_instance_profile.eb_ec2.name
}

output "eb_service_role_arn" {
  description = "ARN of the Elastic Beanstalk service IAM role"
  value       = aws_iam_role.eb_service.arn
}

output "eb_service_role_name" {
  description = "Name of the Elastic Beanstalk service IAM role"
  value       = aws_iam_role.eb_service.name
}

output "github_deploy_role_arn" {
  description = "ARN of the GitHub Actions OIDC deployment role"
  value       = aws_iam_role.github_deploy.arn
}
