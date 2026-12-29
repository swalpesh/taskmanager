output "cluster_name" {
  value = aws_eks_cluster.this.name
}

output "kubeconfig_command" {
  description = "Run this to point kubectl at the cluster"
  value       = "aws eks update-kubeconfig --name ${aws_eks_cluster.this.name} --region ${var.aws_region}"
}

output "ecr_registry" {
  value = "${local.account_id}.dkr.ecr.${var.aws_region}.amazonaws.com"
}

output "ecr_push_role_arn" {
  value = aws_iam_role.ecr_push.arn
}

output "deploy_role_arns" {
  description = "One role per GitHub environment (dev, test, prod)"
  value       = { for env, role in aws_iam_role.deploy : env => role.arn }
}