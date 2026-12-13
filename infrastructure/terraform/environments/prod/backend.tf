# Partial S3 backend configuration.
# Initialize with:
#   terraform init -backend-config=backend.hcl
# For offline validation without AWS credentials:
#   terraform init -backend=false
terraform {
  backend "s3" {}
}
