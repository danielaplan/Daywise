# Deployment and DevOps

GitHub feature branches and pull requests support review. GitHub Actions validates proposed changes; the required Validate Daywise status check was observed on main. Full branch-protection details were not accessible. Cloudflare Pages independently deploys main after integration; post-merge CI and deployment may run concurrently.

Configuration: Node.js 24.11.1, root daywise-ui-preview, build npm run build, output dist. Production and preview use their respective paired Neon Auth and Data API endpoints. Frontend environment variables are not a place for secrets. Database migrations are separately managed, not automatically applied by the frontend deployment.

Historical deployment evidence: main commit 03a38c3e5c6c82c84c9d121919c6de2d36e421bd successfully deployed on Dec 22, 2026, in about 23 seconds; post-merge CI also passed. This is not a current uptime check. The V1 release tag predates the CI workflow.

References: [CI](../../.github/workflows/ci.yml), [maintenance workflow](../maintenance-workflow.md), [live beta](https://daywise-5fe.pages.dev/). Preserve historical TESTING; start new work from current main.
