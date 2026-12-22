# Testing and quality assurance

Testing combines static checks, functional and integration checks, security validation, deployed smoke checks and beta feedback. Coverage targets all eight modules, including scheduling, task lifecycle, notes, habit check-ins, focus recovery, insights and preferences.

Recorded historical results: CI lint, TypeScript compilation, build and release assertions passed; Google sign-in and account isolation were exercised; isolated synthetic account deletion and cascading workspace deletion succeeded. Responsive and mock-data browser checks were reported in the release review. These are historical observations, not a fresh test run or exhaustive coverage claim.

The [CI workflow](../../.github/workflows/ci.yml) installs locked dependencies, runs lint, verify:release and launch assertions using synthetic endpoint configuration. It does not exercise live database or browser flows. [PR 9](https://github.com/danielaplan/Daywise/pull/9) introduced the workflow.

Pending: automated browser regression, broader database regression automation, load testing, structured beta acceptance and immediate bearer-token revocation assurance. Proposed tools include Vitest and Playwright; neither is claimed to be installed. A passing build is not proof of correct application behavior.
