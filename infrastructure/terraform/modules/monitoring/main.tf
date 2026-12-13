data "aws_region" "current" {}

resource "aws_sns_topic" "alerts" {
  name = "${var.app_name}-alerts"
  tags = var.tags
}

resource "aws_sns_topic_subscription" "email" {
  count = var.alert_email != "" ? 1 : 0

  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

resource "aws_cloudwatch_metric_alarm" "eb_environment_health" {
  for_each = var.environment_names

  alarm_name          = "${each.value}-health-degraded"
  comparison_operator = "GreaterThanOrEqualToThreshold"
  evaluation_periods  = 2
  metric_name         = "EnvironmentHealth"
  namespace           = "AWS/ElasticBeanstalk"
  period              = 60
  statistic           = "Maximum"
  # EB EnvironmentHealth codes: 0=Ok, 5=Info, 10=Unknown, 15=Warning, 20=Degraded, 25=Severe
  threshold          = 15
  alarm_description  = "Triggers when Elastic Beanstalk environment ${each.value} enters Warning/Degraded/Severe health"
  treat_missing_data = "notBreaching"

  dimensions = {
    EnvironmentName = each.value
  }

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
  tags          = var.tags
}

resource "aws_cloudwatch_metric_alarm" "eb_http_5xx" {
  for_each = var.environment_names

  alarm_name          = "${each.value}-http-5xx-spike"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "ApplicationRequests5xx"
  namespace           = "AWS/ElasticBeanstalk"
  period              = 60
  statistic           = "Sum"
  threshold           = 5
  alarm_description   = "Triggers when 5xx responses exceed 5 per minute on ${each.value}"
  treat_missing_data  = "notBreaching"

  dimensions = {
    EnvironmentName = each.value
  }

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
  tags          = var.tags
}

resource "aws_cloudwatch_dashboard" "eb_overview" {
  dashboard_name = "${var.app_name}-overview"

  dashboard_body = jsonencode({
    widgets = [
      {
        type   = "metric"
        x      = 0
        y      = 0
        width  = 12
        height = 6
        properties = {
          title   = "Elastic Beanstalk Environment Health (0=Ok, >=15=Warning)"
          region  = data.aws_region.current.name
          stat    = "Maximum"
          period  = 60
          metrics = [for slot, env_name in var.environment_names : ["AWS/ElasticBeanstalk", "EnvironmentHealth", "EnvironmentName", env_name]]
        }
      },
      {
        type   = "metric"
        x      = 12
        y      = 0
        width  = 12
        height = 6
        properties = {
          title  = "HTTP 2xx vs 5xx Request Counts"
          region = data.aws_region.current.name
          stat   = "Sum"
          period = 60
          metrics = concat(
            [for slot, env_name in var.environment_names : ["AWS/ElasticBeanstalk", "ApplicationRequests2xx", "EnvironmentName", env_name]],
            [for slot, env_name in var.environment_names : ["AWS/ElasticBeanstalk", "ApplicationRequests5xx", "EnvironmentName", env_name]]
          )
        }
      },
      {
        type   = "metric"
        x      = 0
        y      = 6
        width  = 12
        height = 6
        properties = {
          title   = "Application Latency P95 (seconds)"
          region  = data.aws_region.current.name
          stat    = "Average"
          period  = 60
          metrics = [for slot, env_name in var.environment_names : ["AWS/ElasticBeanstalk", "ApplicationLatencyP95", "EnvironmentName", env_name]]
        }
      },
      {
        type   = "metric"
        x      = 12
        y      = 6
        width  = 12
        height = 6
        properties = {
          title   = "EC2 CPU Utilization (%)"
          region  = data.aws_region.current.name
          stat    = "Average"
          period  = 60
          metrics = [for slot, env_name in var.environment_names : ["AWS/ElasticBeanstalk", "CPUUtilization", "EnvironmentName", env_name]]
        }
      }
    ]
  })
}
