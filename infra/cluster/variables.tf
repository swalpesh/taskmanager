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