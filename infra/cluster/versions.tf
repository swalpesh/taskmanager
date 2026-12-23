terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.80"
    }
  }

  # State lives in the bucket made by infra/bootstrap. The bucket name contains
  # your account id, so it is passed at init time:
  #   terraform init -backend-config="bucket=taskmanager-tfstate-<ACCOUNT_ID>"
  backend "s3" {
    key          = "cluster/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true # native S3 state locking (Terraform 1.10+)
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project   = "taskmanager"
      ManagedBy = "terraform"
    }
  }
}

data "aws_caller_identity" "current" {}
data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  name         = "taskmanager"
  account_id   = data.aws_caller_identity.current.account_id
  environments = toset(["dev", "test", "prod"])
  azs          = slice(data.aws_availability_zones.available.names, 0, 2)
}