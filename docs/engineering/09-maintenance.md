# Maintenance and disaster recovery

Proposed cadence: weekly dependency, security, resource and issue review; documentation updates per release; quarterly isolated recovery drills. CI and automatic frontend deployment already exist. Automated uptime alerts, independent backups and recovery drills are not established by this document.

## Incident runbook
1. Identify whether the failure affects application delivery, authentication, database or a provider. Preserve sanitized evidence and communicate impact.
2. For frontend failures, inspect deployment logs and identify a known-good deployment with compatible schema and production endpoints. Obtain maintainer approval before rollback.
3. For database corruption, identify the affected time and available recovery points. Restore only into an approved isolated environment first; validate data integrity, permissions and application compatibility. Obtain explicit approval before any production restoration.
4. For security incidents, contain exposure, revoke affected access as appropriate, preserve evidence and assess applicable notification obligations.
5. Verify recovery with smoke checks, document impact and prevention, and update the runbook.

Proposed RTO: 30 minutes. Proposed RPO: one hour. Neither has been demonstrated. Historical Neon history retention was six hours; verify current retention before relying on it. Daily independent backups alone cannot meet a one-hour RPO. Design encrypted, access-controlled backups with tested restoration and appropriate retention before enabling them. Production-derived branches can contain personal data; prefer synthetic drills.

No destructive recovery operation should run automatically. Automation may detect failures, notify and prepare options; production changes require approval. Do not assume a frontend rollback reverses database changes.
