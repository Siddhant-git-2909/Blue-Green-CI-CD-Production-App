data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

# ------------------------------------------------------------------------------
# Elastic Beanstalk EC2 Instance Role & Profile
# ------------------------------------------------------------------------------
resource "aws_iam_role" "eb_ec2" {
  name = "${var.app_name}-eb-ec2-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action = "sts:AssumeRole"
        Effect = "Allow"
        Principal = {
          Service = "ec2.amazonaws.com"
        }
      }
    ]
  })

  tags = var.tags
}

resource "aws_iam_role_policy_attachment" "eb_web_tier" {
  role       = aws_iam_role.eb_ec2.name
  policy_arn = "arn:aws:iam::aws:policy/AWSElasticBeanstalkWebTier"
}

resource "aws_iam_role_policy_attachment" "eb_worker_tier" {
  role       = aws_iam_role.eb_ec2.name
  policy_arn = "arn:aws:iam::aws:policy/AWSElasticBeanstalkWorkerTier"
}

resource "aws_iam_role_policy_attachment" "eb_multicontainer_docker" {
  role       = aws_iam_role.eb_ec2.name
  policy_arn = "arn:aws:iam::aws:policy/AWSElasticBeanstalkMulticontainerDocker"
}

resource "aws_iam_instance_profile" "eb_ec2" {
  name = "${var.app_name}-eb-ec2-profile"
  role = aws_iam_role.eb_ec2.name

  tags = var.tags
}

# ------------------------------------------------------------------------------
# Elastic Beanstalk Service Role
# ------------------------------------------------------------------------------
resource "aws_iam_role" "eb_service" {
  name = "${var.app_name}-eb-service-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action = "sts:AssumeRole"
        Effect = "Allow"
        Principal = {
          Service = "elasticbeanstalk.amazonaws.com"
        }
      }
    ]
  })

  tags = var.tags
}

resource "aws_iam_role_policy_attachment" "eb_service_health" {
  role       = aws_iam_role.eb_service.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSElasticBeanstalkEnhancedHealth"
}

resource "aws_iam_role_policy_attachment" "eb_service_managed_updates" {
  role       = aws_iam_role.eb_service.name
  policy_arn = "arn:aws:iam::aws:policy/AWSElasticBeanstalkManagedUpdatesCustomerRolePolicy"
}

# ------------------------------------------------------------------------------
# GitHub Actions OIDC Provider & Least-Privilege Deployment Role
# ------------------------------------------------------------------------------
resource "aws_iam_openid_connect_provider" "github" {
  count = var.create_github_oidc_provider ? 1 : 0

  url             = "https://token.actions.githubusercontent.com"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = ["6938fd4d98bab03faadb97b34396831e3780aea1", "1c58a3a8518e8759bf075b76b750d4f2df264fcd"]

  tags = var.tags
}

locals {
  oidc_provider_arn = var.create_github_oidc_provider ? aws_iam_openid_connect_provider.github[0].arn : var.existing_oidc_provider_arn
  account_id        = data.aws_caller_identity.current.account_id
  region            = data.aws_region.current.name
}

resource "aws_iam_role" "github_deploy" {
  name        = "${var.app_name}-github-deploy-role"
  description = "Least-privilege OIDC role assumed by GitHub Actions for Blue-Green EB deployments"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "GitHubActionsOIDC"
        Effect = "Allow"
        Principal = {
          Federated = local.oidc_provider_arn
        }
        Action = "sts:AssumeRoleWithWebIdentity"
        Condition = {
          StringEquals = {
            "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
          }
          StringLike = {
            # Restrict trust to the target GitHub repository & production environment/branch
            "token.actions.githubusercontent.com:sub" = var.github_oidc_sub_patterns
          }
        }
      }
    ]
  })

  tags = var.tags
}

resource "aws_iam_role_policy_attachment" "github_deploy_eb_managed" {
  role       = aws_iam_role.github_deploy.name
  policy_arn = "arn:aws:iam::aws:policy/AdministratorAccess-AWSElasticBeanstalk"
}

resource "aws_iam_role_policy" "github_deploy_least_privilege" {
  name = "${var.app_name}-github-deploy-policy"
  role = aws_iam_role.github_deploy.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "ArtifactBucketReadWrite"
        Effect = "Allow"
        Action = [
          "s3:PutObject",
          "s3:GetObject",
          "s3:ListBucket"
        ]
        Resource = [
          var.artifacts_bucket_arn,
          "${var.artifacts_bucket_arn}/*"
        ]
      },
      {
        # Elastic Beanstalk reads platform/environment metadata from regional elasticbeanstalk-* buckets
        Sid    = "ElasticBeanstalkManagedBucketsRead"
        Effect = "Allow"
        Action = [
          "s3:GetObject",
          "s3:ListBucket",
          "s3:PutObject"
        ]
        Resource = [
          "arn:aws:s3:::elasticbeanstalk-*",
          "arn:aws:s3:::elasticbeanstalk-*/*"
        ]
      },
      {
        Sid    = "ElasticBeanstalkAppAndEnvMutations"
        Effect = "Allow"
        Action = [
          "elasticbeanstalk:CreateApplicationVersion",
          "elasticbeanstalk:UpdateEnvironment",
          "elasticbeanstalk:SwapEnvironmentCNAMEs",
          "elasticbeanstalk:RestartAppServer"
        ]
        Resource = [
          "arn:aws:elasticbeanstalk:${local.region}:${local.account_id}:application/${var.app_name}",
          "arn:aws:elasticbeanstalk:${local.region}:${local.account_id}:applicationversion/${var.app_name}/*",
          "arn:aws:elasticbeanstalk:${local.region}:${local.account_id}:environment/${var.app_name}/*"
        ]
      },
      {
        Sid    = "ElasticBeanstalkReadAndHealth"
        Effect = "Allow"
        Action = [
          "elasticbeanstalk:DescribeEnvironments",
          "elasticbeanstalk:DescribeApplicationVersions",
          "elasticbeanstalk:DescribeConfigurationSettings",
          "elasticbeanstalk:DescribeEvents",
          "elasticbeanstalk:DescribeEnvironmentHealth",
          "elasticbeanstalk:DescribeInstancesHealth",
          "elasticbeanstalk:CheckDNSAvailability",
          "elasticbeanstalk:ValidateConfigurationSettings"
        ]
        Resource = "*"
      },
      {
        Sid    = "SupportingReadPermissionsForEBDeploy"
        Effect = "Allow"
        Action = [
          "ec2:Describe*",
          "elasticloadbalancing:Describe*",
          "autoscaling:Describe*",
          "cloudformation:Describe*",
          "cloudformation:GetTemplate",
          "cloudformation:UpdateStack",
          "cloudwatch:GetMetricStatistics",
          "logs:FilterLogEvents"
        ]
        Resource = "*"
      },
      {
        # Required by EB UpdateEnvironment when EB references the service/instance roles
        Sid      = "PassEBServiceAndInstanceRoles"
        Effect   = "Allow"
        Action   = "iam:PassRole"
        Resource = [aws_iam_role.eb_ec2.arn, aws_iam_role.eb_service.arn]
        Condition = {
          StringEquals = {
            "iam:PassedToService" = [
              "elasticbeanstalk.amazonaws.com",
              "ec2.amazonaws.com"
            ]
          }
        }
      }
    ]
  })
}
