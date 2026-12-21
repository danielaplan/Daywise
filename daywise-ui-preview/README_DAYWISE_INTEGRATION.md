# Daywise development and release checks

Daywise uses React, Vite, managed Neon Auth with Google, and the Neon Data API. The workspace includes My Day, Tasks, Planner, Vault, Habits, Focus, Insights and Settings. Task edits use the version-checked save_task_atomic function from migration 0010.

## Local development

Run commands from daywise-ui-preview. Use Node 24 and npm with the checked-in lockfile. Copy .env.example to .env.local and supply only VITE_NEON_AUTH_URL and VITE_NEON_DATA_API_URL for one Neon development branch. Both are public browser endpoints. Keep passwords, connection strings, session data, provider secrets and administrative keys out of Vite variables.

```sh
npm ci --strict-peer-deps --ignore-scripts
npm run lint
npm run verify:release
npm run preview -- --host localhost --port 5175 --strictPort
```

Use npm run dev for ordinary local development. The preview serves the compiled application with the same headers emitted into dist/_headers for [Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/headers/). The build restricts external connections to the two configured Neon origins. Inline styles support the existing React layout. Inline scripts are disallowed.

The release check requires matching ep identifiers, regional domains and database names on the neonauth and apirest hosts. It tests rejected configurations, header drift and private files in a temporary directory. Confirm the intended branch separately.

## Database and release boundaries

The existing development branch has schema migrations 0001 through 0014. Do not replay them on an initialized branch. On a separately approved fresh target, establish Neon Auth, Data API and the required roles first. Apply the numbered schema migrations in order, excluding the verification files. Use fresh schema and empty application tables. Do not clone development accounts, test relations or private data into production.

Run db/checks/release_permissions.sql as a read-only preflight, then compare policy definitions and function bodies against the reviewed schema. Investigate every returned row. The preflight alone cannot prove tenant isolation. Test independent accounts, role permissions, stale saves and anonymous access. Only public should be exposed by the Data API. Keep development-only controls out of the bundle. The historical standalone test components are unmounted.

## Managed Auth production handoff

Follow [Neon's production checklist](https://neon.com/docs/auth/production-checklist) and [OAuth setup guide](https://neon.com/docs/auth/guides/setup-oauth) on the intended production branch.

1. Confirm managed patches or non-applicability and review enabled plugins. Keep unused sign-in methods off.
2. Register an application-owned Google OAuth client. Shared Google credentials are for development. Set Google's authorized redirect URI to the callback shown by Neon for that branch (the Auth base URL followed by /callback/google). Configure the client ID and secret in Neon only. Never put the secret in a Vite variable.
3. Set the application name to Daywise. Allow the exact HTTPS app origin as a trusted domain. This is the destination after OAuth, distinct from Google's callback. Disable localhost on production. Plan custom email delivery if managed Auth emails are used.
4. Set both public endpoints for the same production branch and rebuild. Verify headers on the deployed host and repeat sign-in, reload, account isolation and sign-out. A local build cannot establish production readiness of the OAuth credentials, host or branch.

The current local preview uses development data. Do not publish its dist directory.

## Task acceptance checklist

- [ ] Google sign-in/out works and only the current user's tasks/lists appear.
- [ ] My Day shows a timezone-based date, planned-today tasks, overdue tasks, unfinished plans, and completed-today tasks.
- [ ] Tasks page shows open tasks sorted by priority (high → medium → low), then due date.
- [ ] Create a task; create and select a personal list; edit details and titles.
- [ ] Complete/reopen, move to today, and permanently delete a disposable task.
- [ ] Change a task in Browser A while its editor is open in Browser B; observe the refresh-conflict message.
- [ ] Close an unsaved task editor; keep editing or discard via the dialog.
- [ ] Delete a list and verify linked tasks are preserved in Inbox.
- [ ] Test both desktop and mobile widths (mobile task editor fills the screen).
- [ ] Retest Account B's isolation before treating this UI as secure.
