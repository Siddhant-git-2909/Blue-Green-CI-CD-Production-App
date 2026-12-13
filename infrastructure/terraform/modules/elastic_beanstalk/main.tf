resource "aws_elastic_beanstalk_application" "this" {
  name        = var.app_name
  description = "Blue-Green Production Web Application"

  appversion_lifecycle {
    service_role          = var.eb_service_role_arn
    max_count             = 50
    delete_source_from_s3 = false
  }

  tags = var.tags
}

resource "aws_s3_object" "bootstrap" {
  count = var.bootstrap_artifact_path != "" ? 1 : 0

  bucket = var.artifacts_bucket_id
  key    = "releases/bootstrap-v1.0.0.zip"
  source = var.bootstrap_artifact_path
  etag   = filemd5(var.bootstrap_artifact_path)

  tags = var.tags
}

resource "aws_elastic_beanstalk_application_version" "bootstrap" {
  count = var.bootstrap_artifact_path != "" ? 1 : 0

  name        = "${var.app_name}-bootstrap-${substr(filemd5(var.bootstrap_artifact_path), 0, 8)}"
  application = aws_elastic_beanstalk_application.this.name
  description = "Initial bootstrap release provisioned by Terraform"
  bucket      = var.artifacts_bucket_id
  key         = aws_s3_object.bootstrap[0].key

  lifecycle {
    create_before_destroy = true
  }

  tags = var.tags
}

data "aws_elastic_beanstalk_solution_stack" "nodejs_20" {
  count = var.solution_stack_name == "" ? 1 : 0

  most_recent = true
  name_regex  = "^64bit Amazon Linux 2023 .* running Node\\.js (20|22)"
}

locals {
  resolved_solution_stack = var.solution_stack_name != "" ? var.solution_stack_name : data.aws_elastic_beanstalk_solution_stack.nodejs_20[0].name
  slots = {
    blue = {
      initial_cname_prefix = "${var.app_name}-prod"
      initial_role         = "production"
    }
    green = {
      initial_cname_prefix = "${var.app_name}-staging"
      initial_role         = "staging"
    }
  }
}

resource "aws_elastic_beanstalk_environment" "slot" {
  for_each = local.slots

  name                = "${var.app_name}-${each.key}"
  application         = aws_elastic_beanstalk_application.this.name
  solution_stack_name = local.resolved_solution_stack
  tier                = "WebServer"
  cname_prefix        = each.value.initial_cname_prefix
  version_label       = length(aws_elastic_beanstalk_application_version.bootstrap) > 0 ? aws_elastic_beanstalk_application_version.bootstrap[0].name : null

  # CI/CD updates version_label on the inactive slot and swaps CNAMEs via EB API;
  # ignoring these prevents Terraform from reverting live production state on later runs.
  lifecycle {
    ignore_changes = [
      version_label,
      cname_prefix,
      solution_stack_name
    ]
  }

  # VPC & Subnet placement (uses default VPC subnets without NAT Gateways)
  setting {
    namespace = "aws:ec2:vpc"
    name      = "VPCId"
    value     = var.vpc_id
  }

  setting {
    namespace = "aws:ec2:vpc"
    name      = "Subnets"
    value     = join(",", var.subnet_ids)
  }

  setting {
    namespace = "aws:ec2:vpc"
    name      = "ELBSubnets"
    value     = join(",", var.subnet_ids)
  }

  setting {
    namespace = "aws:ec2:vpc"
    name      = "ELBScheme"
    value     = "public"
  }

  # IAM & EC2 Compute Configuration (enforce IMDSv2 and private EC2 SG)
  setting {
    namespace = "aws:autoscaling:launchconfiguration"
    name      = "IamInstanceProfile"
    value     = var.eb_ec2_instance_profile_name
  }

  setting {
    namespace = "aws:autoscaling:launchconfiguration"
    name      = "InstanceType"
    value     = var.instance_type
  }

  setting {
    namespace = "aws:autoscaling:launchconfiguration"
    name      = "SecurityGroups"
    value     = var.ec2_security_group_id
  }

  setting {
    namespace = "aws:autoscaling:launchconfiguration"
    name      = "DisableIMDSv1"
    value     = "true"
  }

  setting {
    namespace = "aws:elasticbeanstalk:environment"
    name      = "ServiceRole"
    value     = var.eb_service_role_name
  }

  setting {
    namespace = "aws:elasticbeanstalk:environment"
    name      = "EnvironmentType"
    value     = "LoadBalanced"
  }

  setting {
    namespace = "aws:elasticbeanstalk:environment"
    name      = "LoadBalancerType"
    value     = "application"
  }

  setting {
    namespace = "aws:elbv2:loadbalancer"
    name      = "SecurityGroups"
    value     = var.alb_security_group_id
  }

  setting {
    namespace = "aws:elbv2:loadbalancer"
    name      = "ManagedSecurityGroup"
    value     = var.alb_security_group_id
  }

  # Auto Scaling
  setting {
    namespace = "aws:autoscaling:asg"
    name      = "MinSize"
    value     = tostring(var.min_instances)
  }

  setting {
    namespace = "aws:autoscaling:asg"
    name      = "MaxSize"
    value     = tostring(var.max_instances)
  }

  # Enhanced Health Reporting & CloudWatch Logs Streaming
  setting {
    namespace = "aws:elasticbeanstalk:healthreporting:system"
    name      = "SystemType"
    value     = "enhanced"
  }

  setting {
    namespace = "aws:elasticbeanstalk:cloudwatch:logs"
    name      = "StreamLogs"
    value     = "true"
  }

  setting {
    namespace = "aws:elasticbeanstalk:cloudwatch:logs"
    name      = "DeleteOnTerminate"
    value     = "false"
  }

  setting {
    namespace = "aws:elasticbeanstalk:cloudwatch:logs"
    name      = "RetentionInDays"
    value     = tostring(var.log_retention_days)
  }

  setting {
    namespace = "aws:elasticbeanstalk:cloudwatch:logs:health"
    name      = "HealthStreamingEnabled"
    value     = "true"
  }

  setting {
    namespace = "aws:elasticbeanstalk:cloudwatch:logs:health"
    name      = "DeleteOnTerminate"
    value     = "false"
  }

  setting {
    namespace = "aws:elasticbeanstalk:cloudwatch:logs:health"
    name      = "RetentionInDays"
    value     = tostring(var.log_retention_days)
  }

  # ALB Target Process & Connection Draining
  setting {
    namespace = "aws:elasticbeanstalk:environment:process:default"
    name      = "HealthCheckPath"
    value     = "/health"
  }

  setting {
    namespace = "aws:elasticbeanstalk:environment:process:default"
    name      = "Port"
    value     = tostring(var.app_port)
  }

  setting {
    namespace = "aws:elasticbeanstalk:environment:process:default"
    name      = "Protocol"
    value     = "HTTP"
  }

  setting {
    namespace = "aws:elasticbeanstalk:environment:process:default"
    name      = "MatcherHTTPCode"
    value     = "200"
  }

  setting {
    namespace = "aws:elasticbeanstalk:environment:process:default"
    name      = "HealthCheckInterval"
    value     = "15"
  }

  setting {
    namespace = "aws:elasticbeanstalk:environment:process:default"
    name      = "HealthCheckTimeout"
    value     = "5"
  }

  setting {
    namespace = "aws:elasticbeanstalk:environment:process:default"
    name      = "DeregistrationDelay"
    value     = "30"
  }

  # Deployment Policy within a single slot
  setting {
    namespace = "aws:elasticbeanstalk:command"
    name      = "DeploymentPolicy"
    value     = "Rolling"
  }

  setting {
    namespace = "aws:elasticbeanstalk:command"
    name      = "BatchSizeType"
    value     = "Percentage"
  }

  setting {
    namespace = "aws:elasticbeanstalk:command"
    name      = "BatchSize"
    value     = "50"
  }

  setting {
    namespace = "aws:elasticbeanstalk:managedactions"
    name      = "ManagedActionsEnabled"
    value     = "false"
  }

  # Application Runtime Environment Variables
  setting {
    namespace = "aws:elasticbeanstalk:application:environment"
    name      = "PORT"
    value     = tostring(var.app_port)
  }

  setting {
    namespace = "aws:elasticbeanstalk:application:environment"
    name      = "NODE_ENV"
    value     = "production"
  }

  setting {
    namespace = "aws:elasticbeanstalk:application:environment"
    name      = "ENVIRONMENT_SLOT"
    value     = each.key
  }

  setting {
    namespace = "aws:elasticbeanstalk:application:environment"
    name      = "DEPLOYMENT_ROLE"
    value     = each.value.initial_role
  }

  dynamic "setting" {
    for_each = var.metrics_auth_token != "" ? [1] : []
    content {
      namespace = "aws:elasticbeanstalk:application:environment"
      name      = "METRICS_AUTH_TOKEN"
      value     = var.metrics_auth_token
    }
  }

  tags = merge(var.tags, {
    Slot = each.key
  })
}
