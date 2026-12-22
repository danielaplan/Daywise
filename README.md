# Daywise

**Your day, your priorities, your progress.**

Daywise is a full-stack personal productivity web application that brings daily planning, task management, habit tracking, focused work and personal notes into one synchronized workspace. Built as an independent software development portfolio project, it combines a responsive React interface with managed authentication and a PostgreSQL backend.

[![Live demo](https://img.shields.io/badge/Live%20demo-Daywise-397a60)](https://daywise-5fe.pages.dev/)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)

**[Live website](https://daywise-5fe.pages.dev/)** · **[Current application source (main)](https://github.com/danielaplan/Daywise/tree/main/daywise-ui-preview)** · **[Development guide](https://github.com/danielaplan/Daywise/blob/main/daywise-ui-preview/README_DAYWISE_INTEGRATION.md)**

> **Release status:** V1 portfolio beta is deployed. Google sign-in is currently limited to authorized test accounts; general public registration is not enabled.

## Features

| Module | What it does |
| --- | --- |
| My Day | Organize today's priorities, overdue tasks and completed work. |
| Tasks | Create, edit, prioritize, schedule and organize tasks into personal lists. |
| Planner | Plan upcoming work and review scheduled tasks. |
| Habits | Track daily check-ins, consistency and streaks. |
| Focus | Run timed focus sessions and review session history. |
| Vault | Store and organize personal notes in an account-isolated workspace. |
| Insights | Review productivity trends using personal workspace activity. |
| Settings | Configure timezone and week preferences. |

The interface adapts to desktop and mobile browsers. Authenticated users can access their workspace across connected devices.

## Design preview

The following images are design references, not screenshots of the current production build.

<img src="daywise-ui-preview/design-reference/screens/my_day_dashboard.png" alt="Daywise My Day dashboard design reference" width="760">

[View mobile design reference](daywise-ui-preview/design-reference/screens/daywise_complete_mobile_usability_prototype.png) · [View task management design reference](daywise-ui-preview/design-reference/screens/tasks_management.png)

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | React, TypeScript, Vite, CSS |
| Database | Neon PostgreSQL |
| Authentication | Neon Auth and Google OAuth |
| Data access | Neon Data API and PostgreSQL functions |
| Hosting | Cloudflare Pages |
| Version control | GitHub |

### Architecture

```mermaid
flowchart LR
    A[Desktop or mobile browser] --> B[React application on Cloudflare Pages]
    B --> C[Neon Auth]
    C --> D[Google OAuth]
    B --> E[Neon Data API]
    E --> F[PostgreSQL]
    F --> G[Row-level security and owner-scoped operations]
```

Daywise uses separate development and production environments. PostgreSQL row-level security and owner-scoped mutation functions enforce workspace isolation. Version-checked task updates help prevent conflicting changes.

## Local development

Use the current application on the `main` branch. Node.js 24 and npm are required, along with a configured Neon **development** environment.

```bash
git clone --branch main https://github.com/danielaplan/Daywise.git
cd Daywise/daywise-ui-preview
npm ci
```

Copy `.env.example` to `.env.local` and configure the two browser-safe endpoints for the same Neon development branch:

```dotenv
VITE_NEON_AUTH_URL=
VITE_NEON_DATA_API_URL=
```

```bash
npm run dev
```

For validation:

```bash
npm run lint
npm run verify:release
node scripts/test-launch.mjs
```

See the [development and release guide](https://github.com/danielaplan/Daywise/blob/main/daywise-ui-preview/README_DAYWISE_INTEGRATION.md) for database setup and deployment safeguards. Do not use production credentials or replay migrations on an existing database.

## Project structure

```text
daywise-ui-preview/
├── src/                # Application, modules and data integration
├── db/                 # Database migrations and permission checks
├── public/             # Static assets and legal pages
├── scripts/            # Release validation
└── design-reference/   # UI design references
```

This structure describes the current `main` branch. `TESTING` contains earlier development and proof-of-concept work.

## Security and privacy

- Google authentication and HTTPS.
- Account-scoped database access and tested tenant isolation.
- Managed account deletion with cascading workspace cleanup tested in an isolated environment.
- Production release checks for endpoint pairing and security headers.

Daywise is a restricted portfolio beta, not a certified or unrestricted public service. Additional provider assurance and regulatory review remain outstanding before broader release. Vault notes are not end-to-end encrypted; do not store credentials or highly sensitive information.

[Privacy Policy](https://daywise-5fe.pages.dev/privacy/) · [Terms of Service](https://daywise-5fe.pages.dev/terms/)

## Roadmap

- **V1:** Deployed cloud-based productivity workspace.
- **Next:** Mobile usability improvements and installable progressive web app (PWA).
- **Planned:** Recurring tasks, reminders, improved data portability and offline capabilities.
- **Future exploration:** Native device integrations and advanced insights.

Planned features are not available in the current release.

## Author

Developed by [Daniel Aplan](https://github.com/danielaplan) as a full-stack software development portfolio project.
