# Daywise

**Your day, your priorities, your progress.**

Daywise is a personal productivity web app for desktop and mobile browsers. Plan when to work on a task, keep its deadline separate, and review completed tasks, habit check-ins, and focus time in one workspace.

[Open Daywise](https://daywise-5fe.pages.dev/) · [V1 beta release](https://github.com/danielaplan/Daywise/releases/tag/v1.0.0-beta) · [Application source](daywise-ui-preview/) · [Development guide](daywise-ui-preview/README_DAYWISE_INTEGRATION.md)

> **Restricted portfolio beta · 18+**
> Anyone can view the welcome page and legal documents. Google sign-in is limited to approved test accounts. To enable sign-in, confirm that you are at least 18, agree to the [Terms of Service](https://daywise-5fe.pages.dev/terms/), and acknowledge the [Privacy Policy](https://daywise-5fe.pages.dev/privacy/).

![Daywise’s live welcome page with the age and policy checkbox, Google sign-in button, and sunrise illustration](docs/daywise-welcome.png)

## A day in Daywise

Suppose a report is due Friday. Create it in **Tasks**, set Friday as its due date, and plan to draft it on Wednesday. It appears in **My Day** on Wednesday while the Friday deadline stays visible in the task details. Use **Focus** for a writing session and **Vault** for research notes. Later, **Insights** shows completed work and focus time.

| Workspace | What you can do |
| --- | --- |
| **My Day** | Switch between today’s plan, overdue work, and completed tasks. |
| **Tasks** | Organize tasks in Inbox and custom lists. Filter by priority or due date. New tasks inherit the active list. |
| **Planner** | Browse the calendar and schedule tasks for a selected date. |
| **Habits** | Create daily routines, mark or undo today’s check-in, and track streaks. Set your timezone in Settings to enable check-ins. |
| **Focus** | Run a timed session, recover it after a refresh, and review the 50 most recent finished sessions. |
| **Vault** | Write, search, edit, and delete personal notes. Avoid storing passwords or recovery codes. |
| **Insights** | Review task completions, habit streaks, and focus minutes. Only completed sessions contribute their planned duration. |
| **Settings** | Choose your timezone and the first day of your calendar week. |

**Quick search:** Press **Ctrl + K** on Windows or **⌘ + K** on macOS to find tasks and pages. On mobile, use **More** to reach the rest of the workspace.

## How the app works

Cloudflare Pages serves a React 19 and TypeScript frontend built with Vite. The browser signs in through Neon Auth and sends authenticated requests to the Neon Data API. PostgreSQL stores workspace data and enforces account boundaries.

| Engineering concern | Implementation |
| --- | --- |
| Account isolation | PostgreSQL row-level security scopes reads to the signed-in user. Database functions check ownership on writes. |
| Conflicting edits | The [atomic task save](daywise-ui-preview/db/migrations/0010_atomic_task_save.sql) checks the version being edited so an older draft cannot silently overwrite a newer save. |
| Multiple tabs | The [workspace](daywise-ui-preview/src/App.tsx) uses BroadcastChannel where available. Refreshes can wait while a draft is open. |
| Time and dates | Workspace preferences determine the local day for check-ins and the first day shown in Planner. |
| Release checks | [Verification scripts](daywise-ui-preview/scripts/) check paired Neon endpoints, security headers, and files that must stay out of the build. |

### Beta limits

- Daywise needs a network connection to load and save workspace data. It does not queue offline edits.
- The welcome checkbox records a choice on the sign-in screen only. It does not verify age or create a persistent acceptance record.
- Vault notes are **not end-to-end encrypted**. Account deletion requests go through the contact listed in the privacy policy. The beta has no self-service account deletion or data export screen.

## Run locally

Use Node.js 24, npm, and a separate Neon development environment with Google OAuth, Neon Auth, and the Data API configured. The hosted beta’s Google allowlist is separate from your local setup.

```sh
git clone https://github.com/danielaplan/Daywise.git
cd Daywise/daywise-ui-preview
npm ci
```

1. Follow the [database setup guide](daywise-ui-preview/README_DAYWISE_INTEGRATION.md#database-and-release-boundaries). On a fresh database, apply migrations 0001–0014 in order, skipping verification files. Do not replay migrations on an initialized database.
2. Copy [`.env.example`](daywise-ui-preview/.env.example) to `.env.local`. Set the two public URLs below using the same development branch, region, and database.
3. Allow the local origin in your development authentication settings. Keep production settings separate.

```dotenv
VITE_NEON_AUTH_URL=
VITE_NEON_DATA_API_URL=
```

Vite exposes these values to the browser. Keep database connection strings, OAuth secrets, session tokens, and administrative keys out of `VITE_*` variables.

```sh
npm run dev -- --host localhost --port 5173 --strictPort
```

Open [localhost:5173](http://localhost:5173/). After signing in, initialize **Settings** before your first habit check-in.

### Verify a build

Run these commands from `daywise-ui-preview/`.

```sh
npm run lint
npm run verify:release
node scripts/test-launch.mjs
npm run preview -- --host localhost --port 5175 --strictPort
```

`verify:release` runs TypeScript, builds the app, and checks the generated artifacts and rejection cases. The launch test checks eligibility wording and sign-in guards in source. Live Google sign-in, account isolation, and deployed headers need separate checks.

---

Built by [Daniel Aplan](https://github.com/danielaplan) as an independent full-stack portfolio project.
