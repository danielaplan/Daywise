# Security and privacy

V1 uses Google OAuth through Neon Auth, authenticated Data API requests, PostgreSQL row-level security, controlled database mutations, HTTPS and browser security headers. Historical production inspection found seven application tables with enabled and forced RLS, no anonymous CRUD, no authenticated direct writes and restricted function execution. These findings are not a security certification.

Isolated synthetic testing verified account-specific export queries and cascading deletion; a disposable authenticated account returned to sign-in after deletion and refresh. Immediate invalidation of already-issued bearer tokens was not established. The export query was an administrator test, not a complete user-request workflow.

The [privacy policy](https://daywise-5fe.pages.dev/privacy/) and [terms](https://daywise-5fe.pages.dev/terms/) describe the restricted beta, adult eligibility, processing and user rights. Vault notes are not end-to-end encrypted. Eligibility is self-confirmed without a separately persisted acknowledgment.

Open risks: provider rate limits, session/storage assurance, operational data-rights procedures, privacy governance and applicable regulatory determination, public OAuth requirements. Restricted release is not a compliance exemption. Keep production data and credentials out of logs and public documentation. Report vulnerabilities using [SECURITY.md](../../SECURITY.md).
