variable "aws_region" {
  description = "AWS region to build in"
  type        = string
  default     = "us-east-1"
}

variable "kubernetes_version" {
  description = "EKS Kubernetes version. null = the current default version."
  type        = string
  default     = null
}

variable "node_instance_type" {
  description = "EC2 type for worker nodes. Must be ARM64 (Graviton), because images are built for arm64."
  type        = string
  default     = "t4g.small" # ~11 pods per node; two nodes fit all three environments
}

variable "node_count" {
  description = "Number of worker nodes"
  type        = number
  default     = 2
}

variable "vpc_cidr" {
  description = "Address range for the VPC"
  type        = string
  default     = "10.2.0.0/16"
}

variable "github_repo" {
  description = "GitHub repository allowed to deploy, as owner/name"
  type        = string
}

variable "github_repo_with_ids" {
  description = <<-EOT
    The same repository in GitHub's ID-based OIDC format, owner@OWNER_ID/name@REPO_ID.
    Leave empty at first; fill it in if deploys fail with "Not authorized to
    perform sts:AssumeRoleWithWebIdentity".
  EOT
  type        = string
  default     = ""
}

variable "create_github_oidc_provider" {
  description = "Create GitHub's OIDC provider. Set false if this AWS account already has one."
  type        = bool
  default     = true
}