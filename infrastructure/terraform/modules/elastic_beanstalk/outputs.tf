output "application_name" {
  description = "Elastic Beanstalk application name"
  value       = aws_elastic_beanstalk_application.this.name
}

output "blue_environment_name" {
  description = "Blue environment name"
  value       = aws_elastic_beanstalk_environment.slot["blue"].name
}

output "green_environment_name" {
  description = "Green environment name"
  value       = aws_elastic_beanstalk_environment.slot["green"].name
}

output "blue_environment_cname" {
  description = "Initial Blue CNAME (Note: swaps with Green on deployment)"
  value       = aws_elastic_beanstalk_environment.slot["blue"].cname
}

output "green_environment_cname" {
  description = "Initial Green CNAME (Note: swaps with Blue on deployment)"
  value       = aws_elastic_beanstalk_environment.slot["green"].cname
}

output "environment_names" {
  description = "Map of slot name to Elastic Beanstalk environment name"
  value       = { for k, env in aws_elastic_beanstalk_environment.slot : k => env.name }
}
