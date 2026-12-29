# GitHub Actions reaches AWS with OIDC: no stored AWS keys. Two kinds of role:
#
#   1. ecr-push: used by the build job on dev, release/* and main. It can only
#      push images to the two ECR repositories.
#   2. deploy-<env>: one per environment, used by the deploy job when it runs in
#      the GitHub environment of the same name. Each can only change its own
#      Kubernetes namespace, so a Dev deploy can never touch Prod.

locals {
  oidc_url = "token.actions.githubusercontent.com"

  # GitHub may send the repository by name or in the newer ID-based format.
  repo_subjects = compact([var.github_repo, var.github_repo_with_ids])

  github_oidc_arn = var.create_github_oidc_provider ? aws_iam_openid_connect_provider.github[0].arn : data.aws_iam_openid_connect_provider.github[0].arn
}

resource "aws_iam_openid_connect_provider" "github" {
  count = var.create_github_oidc_provider ? 1 : 0

  url             = "https://${local.oidc_url}"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = ["6938fd4d98bab03faadb97b34396831e3780aea1"]
}

data "aws_iam_openid_connect_provider" "github" {
  count = var.create_github_oidc_provider ? 0 : 1
  url   = "https://${local.oidc_url}"
}

# ---------- 1. Build job: push images ----------

resource "aws_iam_role" "ecr_push" {
  name = "${local.name}-github-ecr-push"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = local.github_oidc_arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = { "${local.oidc_url}:aud" = "sts.amazonaws.com" }
        StringLike = {
          "${local.oidc_url}:sub" = flatten([
            for repo in local.repo_subjects : [
              "repo:${repo}:ref:refs/heads/dev",
              "repo:${repo}:ref:refs/heads/release/*",
              "repo:${repo}:ref:refs/heads/main",
            ]
          ])
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "ecr_push" {
  name = "push-images"
  role = aws_iam_role.ecr_push.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "ecr:GetAuthorizationToken" # log in to ECR (cannot be limited to a repository)
        Resource = "*"
      },
      {
        Effect = "Allow"
        Action = [
          "ecr:BatchCheckLayerAvailability",
          "ecr:BatchGetImage",
          "ecr:GetDownloadUrlForLayer",
          "ecr:InitiateLayerUpload",
          "ecr:UploadLayerPart",
          "ecr:CompleteLayerUpload",
          "ecr:PutImage",
          "ecr:DescribeImages",
        ]
        Resource = [for repo in aws_ecr_repository.this : repo.arn]
      },
    ]
  })
}

# ---------- 2. Deploy jobs: one role per environment ----------

resource "aws_iam_role" "deploy" {
  for_each = local.environments

  name = "${local.name}-github-deploy-${each.key}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = local.github_oidc_arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "${local.oidc_url}:aud" = "sts.amazonaws.com"
          # Only a job running in the matching GitHub environment gets this role.
          "${local.oidc_url}:sub" = [for repo in local.repo_subjects : "repo:${repo}:environment:${each.key}"]
        }
      }
    }]
  })
}

# The deploy job only needs to look up the cluster to build its kubeconfig.
resource "aws_iam_role_policy" "deploy" {
  for_each = aws_iam_role.deploy

  name = "describe-cluster"
  role = each.value.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "eks:DescribeCluster"
      Resource = aws_eks_cluster.this.arn
    }]
  })
}

# Inside Kubernetes: each deploy role may edit only its own namespace.
resource "aws_eks_access_entry" "deploy" {
  for_each = aws_iam_role.deploy

  cluster_name  = aws_eks_cluster.this.name
  principal_arn = each.value.arn
}

resource "aws_eks_access_policy_association" "deploy" {
  for_each = aws_iam_role.deploy

  cluster_name  = aws_eks_cluster.this.name
  principal_arn = each.value.arn
  policy_arn    = "arn:aws:eks::aws:cluster-access-policy/AmazonEKSEditPolicy"

  access_scope {
    type       = "namespace"
    namespaces = [each.key]
  }

  depends_on = [aws_eks_access_entry.deploy]
}