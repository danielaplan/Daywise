# System and database architecture

React and TypeScript form the browser application, Vite builds static assets, Cloudflare Pages delivers them, and the browser communicates directly with Neon Auth and Data API. Cloudflare is not a custom backend proxy. PostgreSQL provides persistent storage and authorization.

```mermaid
flowchart LR
  C[Cloudflare Pages] -->|Static assets| B[React browser app]
  B --> A[Neon Auth]
  A --> G[Google OAuth]
  B --> D[Neon Data API]
  D --> P[(PostgreSQL)]
```

Seven application tables: user_settings (preferences), task_lists (categories), tasks (work items), vault_notes (notes), habits (routines), habit_checkins (daily completion), focus_sessions (timer history). My Day, Planner and Insights reuse existing records.

```mermaid
erDiagram
  ACCOUNT ||--o| USER_SETTINGS : owns
  ACCOUNT ||--o{ TASK_LISTS : owns
  ACCOUNT ||--o{ TASKS : owns
  ACCOUNT ||--o{ VAULT_NOTES : owns
  ACCOUNT ||--o{ HABITS : owns
  ACCOUNT ||--o{ FOCUS_SESSIONS : owns
  TASK_LISTS o|--o{ TASKS : groups
  HABITS ||--o{ HABIT_CHECKINS : records
```

Conceptual ERD; authentication tables are provider-managed. Shared tables use row-level account isolation. Foreign keys enforce relationships; list deletion preserves tasks by clearing the list reference, and account deletion cascades through owned records. Controlled SQL functions perform writes, with atomic task saves and optimistic concurrency checks. Schema changes are version-controlled migrations.

PostgreSQL 18 runs in Singapore. Production, development and validation branches separate environments; production-derived clones may contain private data and require safeguards. Synchronization is event-driven refresh, not a guarantee of real-time or offline synchronization.

Source: [V1 application](https://github.com/danielaplan/Daywise/tree/v1.0.0-beta/daywise-ui-preview), [migrations](https://github.com/danielaplan/Daywise/tree/v1.0.0-beta/daywise-ui-preview/db/migrations).
