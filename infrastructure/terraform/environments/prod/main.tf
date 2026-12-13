module "networking" {
  source = "../../modules/networking"

  app_name              = var.app_name
  vpc_id                = var.vpc_id
  app_port              = 8080
  instance_type         = var.instance_type
  allowed_ingress_cidrs = var.allowed_ingress_cidrs
  enable_https          = var.enable_https
  tags                  = var.tags
}

module "storage" {
  source = "../../modules/storage"

  app_name                = var.app_name
  artifact_retention_days = 90
  force_destroy           = false
  tags                    = var.tags
}

module "iam" {
  source = "../../modules/iam"

  app_name                    = var.app_name
  artifacts_bucket_arn        = module.storage.bucket_arn
  create_github_oidc_provider = var.create_github_oidc_provider
  existing_oidc_provider_arn  = var.existing_oidc_provider_arn
  github_oidc_sub_patterns = [
    "repo:${var.github_org}/${var.github_repo}:environment:production",
    "repo:${var.github_org}/${var.github_repo}:ref:refs/heads/main",
    "repo:${var.github_org}/${var.github_repo}:*",
    "repo:${var.github_org}@*/${var.github_repo}@*:*"
  ]
  tags = var.tags
}

module "elastic_beanstalk" {
  source = "../../modules/elastic_beanstalk"

  app_name                     = var.app_name
  solution_stack_name          = var.solution_stack_name
  instance_type                = var.instance_type
  min_instances                = var.min_instances
  max_instances                = var.max_instances
  app_port                     = 8080
  log_retention_days           = 14
  vpc_id                       = module.networking.vpc_id
  subnet_ids                   = module.networking.subnet_ids
  alb_security_group_id        = module.networking.alb_security_group_id
  ec2_security_group_id        = module.networking.ec2_security_group_id
  eb_ec2_instance_profile_name = module.iam.eb_ec2_instance_profile_name
  eb_service_role_name         = module.iam.eb_service_role_name
  eb_service_role_arn          = module.iam.eb_service_role_arn
  artifacts_bucket_id          = module.storage.bucket_id
  bootstrap_artifact_path      = var.bootstrap_artifact_path
  metrics_auth_token           = var.metrics_auth_token
  tags                         = var.tags
}

module "monitoring" {
  source = "../../modules/monitoring"

  app_name          = var.app_name
  environment_names = module.elastic_beanstalk.environment_names
  alert_email       = var.alert_email
  tags              = var.tags
}
