locals {
  images = toset(["taskmanager-api", "taskmanager-web"])
}

resource "aws_ecr_repository" "this" {
  for_each = local.images

  name                 = each.value
  image_tag_mutability = "IMMUTABLE"
  force_delete         = true # let terraform destroy remove it with images inside

  image_scanning_configuration {
    scan_on_push = true # basic vulnerability scan of every pushed image
  }
}

# Keep the 30 newest images and delete older ones, so storage stays cheap.
resource "aws_ecr_lifecycle_policy" "this" {
  for_each   = aws_ecr_repository.this
  repository = each.value.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 30 images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 30
      }
      action = { type = "expire" }
    }]
  })
}