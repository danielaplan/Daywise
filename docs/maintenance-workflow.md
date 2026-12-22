# Daywise maintenance and evolution

Status: proposed operating procedure for maintainer approval. V1 remains the deployed restricted portfolio beta.

## Workstreams
- Documentation: reconstruct the V1 engineering journey and AI-assisted contributions from evidence; maintain current technical references.
- Maintenance: triage real reports, reproduce defects and release focused fixes.
- Expansion: collect suggestions, prioritize and approve future requirements before implementation.

## Triage
| Priority | Example | Response |
| --- | --- | --- |
| P0 | Data exposure, data loss | Contain and investigate immediately; private reporting for security issues |
| P1 | Sign-in or core workflow failure | Prioritize a tested fix |
| P2 | Incorrect behavior with workaround | Schedule maintenance |
| P3 | Minor visual issue | Backlog and batch |
| Enhancement | New capability | Assess benefit, effort, risk and cost before scheduling |

Use existing GitHub labels bug, enhancement, documentation and accessibility. Include priority in the issue description until custom labels are configured. These are prioritization guidelines, not service-level promises.

## Work lifecycle
Backlog → Ready → In progress → Review/testing → Approved → Deployed/Done. GitHub Issues is the initial system of record. A Project board and milestones can be added later; neither is assumed to exist.

Start each branch from current main. Use feature/*, fix/*, hotfix/* or docs/*. Preserve TESTING as historical work until reconciled; do not merge its older source blindly. Use isolated development data. Maintain backwards compatibility; separately authorize and test migrations.

Use a pull request with acceptance criteria, test results, limitations, AI disclosure and rollback plan. Human approval is required before merging main. Cloudflare automatically deploys main; verify the canonical deployment, the intended production endpoints, and relevant live flows. Roll back only to a known-good production deployment with matching endpoints; do not revert to a development-connected deployment.

## Versioning
Keep the existing v1.0.0-beta tag unchanged. Use distinct version tags for subsequent releases, documenting fixes, backwards-compatible additions or major changes. Beta versions can use prerelease suffixes. Do not promise V2 features or a timeline without approval.

## Release gate
Check lint, build and release scripts, relevant browser/device scenarios and affected access boundaries. Use synthetic data for destructive tests. Confirm no secrets or private evidence are committed. Record any deferred checks rather than claiming certification. Keep Google OAuth restricted unless separately approved after public-service clearance.

## Documentation and AI
Record the issue, decision, human contribution, AI contribution, actual changes, evidence, limitations and outcome. Preserve historical records; update the technical reference and changelog as the application evolves. Redact personal data, account IDs, session values and private prompts before public sharing.

## Maintenance cadence
Review issues as time permits, prioritize critical failures, and periodically inspect Neon usage and Cloudflare deployment status. The target of 50 registered testers is a planning assumption, not a measured capacity or guarantee. No automatic monitoring or reminders are configured by this document.
