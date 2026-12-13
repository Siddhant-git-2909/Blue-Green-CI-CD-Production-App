output "application_name" {
  description = "Elastic Beanstalk application name"
  value       = module.elastic_beanstalk.application_name
}

output "blue_environment_name" {
  description = "Blue Elastic Beanstalk environment name"
  value       = module.elastic_beanstalk.blue_environment_name
}

output "green_environment_name" {
  description = "Green Elastic Beanstalk environment name"
  value       = module.elastic_beanstalk.green_environment_name
}

output "initial_production_url" {
  description = "Stable production CNAME URL (initially attached to Blue, swaps with Green)"
  value       = "http://${module.elastic_beanstalk.blue_environment_cname}"
}

output "initial_staging_url" {
  description = "Stable staging CNAME URL (initially attached to Green, swaps with Blue)"
  value       = "http://${module.elastic_beanstalk.green_environment_cname}"
}

output "artifacts_s3_bucket" {
  description = "S3 bucket name for versioned Elastic Beanstalk deployment artifacts"
  value       = module.storage.bucket_id
}

output "github_deploy_role_arn" {
  description = "IAM Role ARN to configure as GitHub Actions variable AWS_DEPLOY_ROLE_ARN"
  value       = module.iam.github_deploy_role_arn
}

output "cloudwatch_dashboard_name" {
  description = "CloudWatch dashboard name for infrastructure metrics"
  value       = module.monitoring.dashboard_name
}

output "alerts_sns_topic_arn" {
  description = "SNS topic ARN for CloudWatch alarms"
  value       = module.monitoring.sns_topic_arn
}
