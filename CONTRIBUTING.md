# Contributing to Daywise

Daywise V1 is a restricted portfolio beta. Contributions and suggestions are welcome for review; public sign-up is not enabled.

## Feedback
Use GitHub Issues for bugs and feature suggestions. Search existing issues first. Keep personal information out of reports. For suspected security incidents, see [SECURITY.md](SECURITY.md).

## Development
Start from the current main branch, not the older TESTING history. Create a feature/*, fix/*, hotfix/* or docs/* branch. Keep work focused on one issue. Use a separate Neon development environment and synthetic data. Follow the [development guide](daywise-ui-preview/README_DAYWISE_INTEGRATION.md).

## Review and release
Open a pull request into main after relevant validation. Record testing evidence, AI contributions, risks and rollback steps. The maintainer approves production releases. Merging main can trigger Cloudflare deployment. Never copy development data into production or apply unreviewed migrations. Check deployed behavior and update the changelog after release.

See [the maintenance workflow](docs/maintenance-workflow.md) for triage and versioning.
