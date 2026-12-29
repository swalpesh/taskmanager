# Full-Stack Task Manager with Multi-Environment CI/CD

**A React + Node.js task manager shipped by a GitHub Actions pipeline to three environments (Dev, Test, Prod) on Amazon EKS. Infrastructure is Terraform, AWS access is keyless (OIDC), Prod needs a human approval, and every result is posted to Slack.**

![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Node.js](https://img.shields.io/badge/Node.js-20-339933?logo=node.js&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-multi--stage-2496ED?logo=docker&logoColor=white)
![Kubernetes](https://img.shields.io/badge/Kubernetes-Amazon%20EKS-326CE5?logo=kubernetes&logoColor=white)
![Terraform](https://img.shields.io/badge/Terraform-1.10+-7B42BC?logo=terraform&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/CI%2FCD-GitHub%20Actions-2088FF?logo=githubactions&logoColor=white)
![AWS](https://img.shields.io/badge/AWS-EKS%20%7C%20ECR%20%7C%20IAM%20%7C%20VPC-FF9900?logo=amazonaws&logoColor=white)

![The same app running in Dev, Test and Prod](docs/images/environments.png)
*The same app in three environments. The badge shows which environment and which commit is answering: Dev and Test run `115da37` from the `dev` and `release/1.0` branches, and Prod runs `5dcb577`, the merge commit on `main`.*

---

## Table of contents

1. [What this project is](#what-this-project-is)
2. [Highlights](#highlights)
3. [Architecture](#architecture)
4. [Branch flow and environments](#branch-flow-and-environments)
5. [The pipeline](#the-pipeline)
6. [Security](#security)
7. [Tech stack](#tech-stack)
8. [The application](#the-application)
9. [Repository structure](#repository-structure)
10. [Run it yourself](#run-it-yourself)
11. [Screenshots](#screenshots)
12. [Challenges I solved](#challenges-i-solved)
13. [What I learned](#what-i-learned)
14. [Cost and teardown](#cost-and-teardown)
15. [What I would add next](#what-i-would-add-next)
16. [Author](#author)

---

## What this project is

Teams don't just write code. They need a safe, repeatable way to move it from a laptop to production. This project builds that delivery path end to end around a small task manager app:

- A **React** front end (served by nginx) and a **Node.js/Express REST API**, both with unit tests.
- **Docker** images for both, so the app runs the same way on a laptop and in the cloud.
- A **branch flow**, `feature/*` → `dev` → `release/*` → `main`, where each branch is an environment.
- A **GitHub Actions** pipeline that tests every change, builds images tagged with the commit SHA, pushes them to **Amazon ECR**, and deploys them to the matching **Kubernetes namespace on EKS**.
- A **manual approval** before anything reaches Prod.
- **Terraform** for the VPC, EKS cluster, worker nodes, ECR repositories and IAM roles, so every environment is built the same way and can be destroyed and rebuilt.
- **Slack** messages for every build and deploy, so failures are seen right away.

The app is deliberately small. The point is the pipeline around it.

---

## Highlights

- **One pipeline, three environments.** The branch name decides where the code goes: `dev` deploys to Dev, `release/*` to Test, and `main` to Prod.
- **Human gate for Prod.** The Prod deploy pauses until a reviewer clicks **Approve and deploy** in GitHub.
- **No stored AWS keys.** GitHub Actions gets short-lived credentials through **OIDC**.
- **Least privilege per environment.** Four IAM roles: one can only push images, and three can each deploy to **one namespace only**. A Dev deploy cannot touch Prod.
- **Immutable, traceable releases.** Every image is tagged with the full commit SHA. ECR tags can't be overwritten. The same SHA shows in the UI badge and is checked by the smoke test.
- **Smoke test after every deploy.** A throwaway pod inside the cluster calls the app through nginx and fails the deploy if the wrong environment or commit answers.
- **Hardened containers.** Non-root users, all Linux capabilities dropped, read-only root filesystem for the API, resource requests and limits, readiness and liveness probes.
- **Protected branches.** `main` and `dev` accept changes only through pull requests with green CI checks.
- **23 unit tests**: 16 for the API and 7 for the React UI, which run in every pipeline and inside the front-end Docker build.

---

## Architecture

```mermaid
flowchart LR
    dev([Developer]) -->|git push| gh[GitHub]
    gh --> ci[CI: tests, image builds,<br/>manifest + Terraform checks]
    ci --> build[Build arm64 images<br/>tag = commit SHA]
    build -->|OIDC: ecr-push role| ecr[(Amazon ECR)]
    build --> pick{Which branch?}
    pick -->|dev| d[Deploy to dev]
    pick -->|release/*| t[Deploy to test]
    pick -->|main| approve[Reviewer approves] --> p[Deploy to prod]
    d & t & p -->|OIDC: deploy role per env| eks
    ci & d & t & p -.result.-> slack([Slack #deploys])

    subgraph aws[AWS us-east-1 · VPC 10.2.0.0/16 · 2 AZs]
        subgraph eks[EKS cluster · 2 Graviton nodes]
            nsd[namespace dev<br/>1 web + 1 api]
            nst[namespace test<br/>1 web + 1 api]
            nsp[namespace prod<br/>2 web + 2 api]
        end
        lb[Load balancer] --> nsp
    end
    ecr -.image pull.-> eks
    user([Users]) --> lb
```

Inside each namespace, nginx serves the React app and forwards `/api` to the API's Kubernetes Service. The browser only ever calls relative URLs, so the same image works in every environment:

```mermaid
flowchart LR
    browser([Browser]) --> web[taskmanager-web<br/>nginx :8080]
    web -->|/api/*| svc[Service taskmanager-api :4000] --> api[taskmanager-api<br/>Node.js + Express]
```

---

## Branch flow and environments

| Branch | What happens | Environment | Approval |
|---|---|---|---|
| `feature/*` | CI only (tests, builds, checks), then a pull request into `dev` | none | n/a |
| `dev` | CI → build → deploy → smoke test | **Dev** namespace | no |
| `release/*` | CI → build → deploy → smoke test | **Test** namespace | no |
| `main` | CI → build → **wait for approval** → deploy → smoke test | **Prod** namespace | **yes** |

| | Dev | Test | Prod |
|---|---|---|---|
| Replicas per app | 1 | 1 | 2 |
| Pod disruption budget | no | no | yes |
| How it's reached | `kubectl port-forward` | `kubectl port-forward` | public load balancer |
| IAM deploy role | `taskmanager-github-deploy-dev` | `...-deploy-test` | `...-deploy-prod` |

All three environments use the same base manifests (`k8s/base`). Each Kustomize overlay (`k8s/overlays/<env>`) holds only what differs, so the whole difference between Dev and Prod is a short, readable diff.

---

## The pipeline

**`ci.yml`** runs on every pull request and every push to `feature/*`, and the deploy workflow calls it too:

1. Backend unit tests (`node:test` + supertest)
2. Frontend component tests (Vitest + Testing Library) and production build
3. Docker build of both images
4. Every Kubernetes overlay rendered with `kubectl kustomize`
5. `terraform fmt -check` and `terraform validate`

**`deploy.yml`** runs on pushes to `dev`, `release/*` and `main`:

| Job | Runs on | Does |
|---|---|---|
| Pick environment | `ubuntu-24.04` | Maps the branch to dev, test or prod |
| CI | (calls `ci.yml`) | All the checks above; nothing deploys unless they pass |
| Build and push | `ubuntu-24.04-arm` | Builds both images for ARM64, tags them with the commit SHA, pushes to ECR (skips a tag that already exists) |
| Deploy | `ubuntu-24.04`, inside the **GitHub environment** | Waits for approval (Prod), assumes that environment's IAM role, runs `kustomize edit set image` + `kubectl apply -k`, waits for `rollout status`, runs the in-cluster smoke test |
| Slack | `ubuntu-24.04` | Always posts the result with branch, commit and a link to the run |

The key line is `environment: ${{ needs.setup.outputs.environment }}`. It puts the deploy job into the GitHub environment, which brings that environment's AWS role, its branch rule and, for Prod, the approval pause.

---

## Security

| Concern | How it's handled |
|---|---|
| AWS credentials in GitHub | **None stored.** Each job exchanges a GitHub OIDC token for temporary AWS credentials. |
| Who may push images | `taskmanager-github-ecr-push` trusts only the `dev`, `release/*` and `main` branches of this repository, and can only push to the two ECR repositories. |
| Who may deploy where | One role per environment. Each trusts only jobs in the **matching GitHub environment** (`sub = repo:…:environment:prod`), and its **EKS access entry** is scoped to **one namespace** with `AmazonEKSEditPolicy`. |
| Prod changes | Required reviewer on the `prod` GitHub environment, plus a deployment branch policy so only `main` can deploy there. |
| Code reaching `main` / `dev` | Branch ruleset: pull request required, CI checks required, force pushes blocked. |
| Containers | Run as non-root (`node` uid 1000, `nginx` uid 101), `allowPrivilegeEscalation: false`, all capabilities dropped, read-only root filesystem for the API, seccomp `RuntimeDefault`. |
| Images | Multi-stage builds (no build tools or dev dependencies at runtime), ECR scan on push, immutable tags. |
| Cluster access | EKS access entries (`API` mode) instead of the old `aws-auth` ConfigMap. |
| Repository hygiene | `.gitignore` keeps `terraform.tfvars`, `*.tfstate`, `.terraform/` and `.env` out of Git; the Slack webhook is a GitHub secret. |

---

## Tech stack

| Area | Tools |
|---|---|
| Front end | React 18, Vite, Vitest, Testing Library |
| Back end | Node.js 20, Express, `node:test`, supertest |
| Containers | Docker multi-stage builds, nginx-unprivileged, Docker Compose |
| Kubernetes | Amazon EKS, Kustomize overlays, Deployments, Services, ConfigMaps, PodDisruptionBudgets, readiness/liveness probes, rolling updates |
| Infrastructure as Code | Terraform: VPC, subnets, EKS cluster + managed node group (Graviton, AL2023), ECR, IAM, EKS access entries; S3 remote state with native locking |
| CI/CD | GitHub Actions, reusable workflows, environments with required reviewers, deployment branch policies, OIDC to AWS, native ARM64 runners |
| Notifications | Slack incoming webhooks through a reusable composite action |

---

## The application

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Liveness check (Docker, Kubernetes probes) |
| `GET` | `/api/info` | Environment name and build version (shown in the UI badge) |
| `GET` | `/api/tasks` | List tasks |
| `POST` | `/api/tasks` | Create a task: `{"title": "Write tests"}` |
| `PATCH` | `/api/tasks/:id` | Update `title` and/or `done` |
| `DELETE` | `/api/tasks/:id` | Delete a task |

Input is validated (title 1–200 characters, `done` must be a boolean), every error is JSON, and the server shuts down cleanly on `SIGTERM` so rolling deploys don't cut off requests. Tasks are kept in memory, so they reset when a pod restarts. A database is the first item under *What I would add next*.

---

## Repository structure

```text
taskmanager/
├── backend/                     # Node.js + Express REST API
│   ├── src/app.js               # routes and validation
│   ├── src/store.js             # in-memory task store
│   ├── src/server.js            # HTTP server, graceful shutdown
│   ├── test/api.test.js         # 16 unit tests
│   └── Dockerfile
├── frontend/                    # React app (Vite)
│   ├── src/App.jsx  src/api.js
│   ├── src/App.test.jsx         # 7 component tests
│   ├── nginx.conf.template      # serves the app, proxies /api
│   └── Dockerfile
├── k8s/
│   ├── namespaces.yaml          # dev, test, prod (applied once by an admin)
│   ├── base/                    # shared Deployments and Services
│   └── overlays/{dev,test,prod} # per-environment differences
├── infra/
│   ├── bootstrap/               # S3 bucket for Terraform state
│   └── cluster/                 # VPC, EKS, ECR, IAM, GitHub OIDC
├── .github/
│   ├── workflows/ci.yml
│   ├── workflows/deploy.yml
│   └── actions/slack-notify/    # reusable Slack step
├── docker-compose.yml
└── docs/images/                 # screenshots
```

---

## Run it yourself

**Locally** (Docker Desktop):

```bash
docker compose up --build      # then open http://localhost:3000
cd backend && npm ci && npm test
cd ../frontend && npm ci && npm test
```

**On AWS:**

```bash
# 1. State bucket (one time)
cd infra/bootstrap && terraform init && terraform apply && cd ../..

# 2. Cluster, ECR, IAM (about 15 minutes)
cd infra/cluster
cp terraform.tfvars.example terraform.tfvars     # set github_repo
terraform init -backend-config="bucket=$(cd ../bootstrap && terraform output -raw state_bucket)"
terraform apply
$(terraform output -raw kubeconfig_command)
cd ../.. && kubectl apply -f k8s/namespaces.yaml
```

Then, in GitHub:
- Set the repository variables `ECR_REGISTRY` and `AWS_ECR_PUSH_ROLE_ARN` and the secret `SLACK_WEBHOOK_URL`.
- Create the environments `dev`, `test` and `prod`, each with its own `AWS_DEPLOY_ROLE_ARN`, its branch policy and, for Prod, a required reviewer.
- Push to `dev`.

---

## Screenshots

**Prod waits for a human.** The run pauses at *Deploy to prod* until a reviewer approves:

![Deploy waiting for review](docs/images/prod-waiting-for-approval.png)

![Approving the Prod deployment](docs/images/approval.png)

**The Prod deploy, step by step.** Deploy role login, kubectl, image update, apply, rollout, smoke test, public URL:

![Deploy to prod steps](docs/images/deploy-prod-steps.png)

**A release deployed to Test** (`release/1.0` → Test namespace):

![Pipeline deploying to Test](docs/images/pipeline-test.png)

**Required checks on the release pull request** into `main`:

![Pull request checks](docs/images/pr-checks.png)

**A broken test is caught.** Backend tests fail on a feature branch, so the code can't be merged, and Slack is told:

![CI failure](docs/images/ci-failure.png)

**Slack `#deploys`**: Dev, Test and Prod deploys, then the CI failure:

![Slack notifications](docs/images/slack.png)

**EKS nodes** are ARM64 (Graviton), matching the images built on ARM runners:

![EKS nodes](docs/images/eks-nodes.png)

**Local run with Docker Compose**: both containers healthy and running as non-root users:

![Docker Compose](docs/images/docker-compose.png)

**Backend unit tests**: 16 pass:

![Backend tests](docs/images/backend-tests.png)

---

## Challenges I solved

| Problem | Cause | Fix |
|---|---|---|
| A broken environment file failed the PR's *Kubernetes manifests* check (`invalid Kustomization: cannot unmarshal string`) | The Test overlay file held text instead of valid Kustomize YAML | Rebuilt it from the Dev overlay and re-rendered all three overlays locally. CI caught it before anything was deployed, which is exactly its job. |
| `kubectl` failed with `no such host` | The cluster had been rebuilt with a new API endpoint, and my kubeconfig still pointed at the old one | Ran `aws eks update-kubeconfig` again after every rebuild |
| `git restore` couldn't undo a manual image change (`pathspec did not match`) | The file had never been committed, so Git had no older copy | Reset the image names with `kustomize edit set image`, and learned why the pipeline edits manifests only inside the runner, never in Git |
| GitHub OIDC subjects can be ID-based (`repo:owner@id/name@id:…`) | GitHub's newer token format doesn't match a name-only trust policy | Trust policies accept both the name-based and ID-based formats from the start |
| The deploy roles can't create namespaces | `AmazonEKSEditPolicy` scoped to a namespace can't create cluster-wide objects, by design | An admin creates `dev`, `test` and `prod` once; the pipeline only works inside them |
| Re-running a deploy would fail on image push | ECR tags are immutable, so the same SHA can't be pushed twice | The build step checks ECR first and skips images that already exist. Re-runs and rollbacks just work. |
| EKS could silently move into extended support at 6× the hourly price | Kubernetes versions leave standard support after about 14 months | `upgrade_policy { support_type = "STANDARD" }` in Terraform |
| `terraform destroy` can hang on the VPC | The Prod load balancer was created by Kubernetes, not Terraform | Teardown deletes the Kubernetes apps first, then runs `terraform destroy` |
| React component tests failed with *Found multiple elements* | Vitest doesn't enable globals, so Testing Library's automatic cleanup didn't run | Explicit `cleanup()` after each test in `setupTests.js` |

---

## What I learned

**Delivery is a system, not a script.** A deploy pipeline is a chain of gates: tests, image build, environment rules, IAM trust, Kubernetes permissions, rollout checks, smoke test. Each gate is simple. Their value comes from being in the right order, and from failing loudly.

**Branches can model environments.** Mapping `dev` → Dev, `release/*` → Test and `main` → Prod made the state of every environment readable from Git history alone, and made "what's in Prod?" a one-line answer.

**Least privilege works in layers.** GitHub decides whether a job may *enter* an environment (branch policy, reviewer). AWS decides which *role* that job gets (OIDC trust on the `sub` claim). EKS decides what the role may *do* (namespace-scoped access entry). I learned to design permissions so that one mistake in one layer still can't reach Prod.

**Build once, configure per environment.** The images contain no environment-specific settings. `APP_ENV` comes from a Kustomize ConfigMap, and nginx gets the API address from `API_URL` at start-up. The same image runs in Dev, Test and Prod, which is what makes testing in Test meaningful.

**Kubernetes is declarative.** I describe what should exist and the cluster makes it so. That includes replacing a pod I deleted, rolling out new versions with `maxUnavailable: 0`, and holding traffic back until readiness probes pass.

**Traceability matters.** Tagging every image with the commit SHA, baking it into the app and showing it in the UI meant I could always answer "which code is running where?" Immutable tags made rollbacks trustworthy.

**Kustomize overlays beat copy-paste.** One base plus three small overlays kept the environments identical except for what *should* differ: replicas, a disruption budget and a public load balancer for Prod.

**Infrastructure as Code is also cost control.** Because everything is Terraform, I could destroy the cluster at the end of each session and rebuild it in about 15 minutes. I also learned the hidden costs: EKS extended support, NAT gateways, public IPv4 addresses and load balancers.

**Read the error, then the layer.** Most problems I hit had clear messages (`no such host`, `pathspec did not match`, `cannot unmarshal string`). The skill was working out which layer each one came from: DNS and kubeconfig, Git, Kustomize, IAM, or the cluster.

**Testing at every level pays off.** Unit tests in CI, tests inside the Docker build, manifest rendering, `terraform validate`, rollout status and an in-cluster smoke test each caught a different kind of mistake. A deliberately broken test proved the gates actually block bad code.

---

## Cost and teardown

While the cluster runs, the main costs are:
- EKS control plane, about $0.10/hour
- two `t4g.small` nodes
- their public IPs
- one load balancer for Prod

That adds up to roughly **$4–5 per day**. Teardown takes two steps:

```bash
kubectl delete -k k8s/overlays/prod && kubectl delete -k k8s/overlays/test && kubectl delete -k k8s/overlays/dev
cd infra/cluster && terraform destroy
```

The state bucket, the GitHub repository, its environments and its variables stay, and they cost nothing.

---

## What I would add next

- A database (Amazon RDS or DynamoDB) so tasks persist and all replicas share them
- HTTPS with the AWS Load Balancer Controller, an Ingress and an ACM certificate
- Private subnets with a NAT gateway for the worker nodes
- Promote the *same* image from Test to Prod instead of rebuilding after the merge
- Horizontal Pod Autoscaler, plus Prometheus and Grafana monitoring (see my [observability project](https://github.com/swalpesh/observability-lab))
- Separate AWS accounts or clusters per environment for stronger isolation
- GitOps with Argo CD instead of `kubectl apply` from the pipeline

---

## Author

**Swalpesh Kotalwar**
M.S. Computer Science, Cleveland State University · AWS Certified Solutions Architect – Associate

[LinkedIn](https://www.linkedin.com/in/swalpesh-kotalwar/) · [GitHub](https://github.com/swalpesh)
