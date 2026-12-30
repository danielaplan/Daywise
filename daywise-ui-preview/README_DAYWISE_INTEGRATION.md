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

## WP-08 local weather

The Pages project root is `daywise-ui-preview`. Deploy the Pages Functions directory alongside the Vite build using the existing Git integration. A static upload of dist alone cannot serve the endpoint. The next deployment picks up the WEATHER_KV binding for its environment.

| Environment | KV namespace |
| --- | --- |
| Preview | daywise-weather-preview |
| Production | daywise-weather-production |

The app sends a POST to `/api/weather` after the user opts in. Its JSON body is an array of latitude and longitude rounded to tenths of a degree. Coordinates stay out of the URL. The card switches providers automatically and credits the source that supplied the reading. Turning weather off clears the browser choice. The separate local daylight preference remains independent.

Vite dev and preview forward validated weather inputs to the shared Daywise Pages endpoint before local fallback. In Pages, responses are cached for 30 minutes in the running Worker and Cloudflare Cache API. KV shares readings across regions and keeps a two-hour fallback. Simultaneous misses share a fetch within a Worker instance. Providers have a 4.5 second timeout each. A provider 429 sets a 30-minute cooldown shared through KV. Provider failures never replace a good reading. Cache API and KV errors degrade to the remaining layers.

### Monitoring and limits

Use Cloudflare Pages Functions logs filtered by `daywise-weather`. Count `upstream-request` by source for provider volume. Compare `memory`, `edge`, `kv` and `joined` with `miss` for cache effectiveness. Look for `provider-limited`, `provider-error`, `stale`, `unavailable`, `kv-write-error` and `upstream-throttled`. Application logs exclude coordinates, IP addresses and account data. Responses include X-Weather-Cache for diagnostics.

Each Worker instance allows 12 requests per minute per IP, with 4 new location misses per minute and 20 per hour per IP. Upstream attempts are limited to 24 per minute across providers and 300 per hour per provider per instance. These are best-effort guards. Isolate restarts, separate data centers and KV propagation can cause extra requests. The separate D1 reservation below applies across instances. Monitor KV usage as the number of active areas grows.

The offline HTML landscape gallery is independent of Pages. Its optional live weather controls use direct provider requests. Commercial deployment requires appropriate provider licensing.

### Shared Open-Meteo budget

Both Cloudflare Pages environments bind WEATHER_QUOTA to the same D1 database, daywise-weather-quota. Keep this binding shared even though WEATHER_KV is separate. The initial schema is in weather/quota.sql. The table stores only slot numbers and reservation timestamps.

Each uncached Open-Meteo attempt must reserve its weighted cost from 9,000 slots through atomic D1 writes. The oldest slot becomes reusable after 24 hours plus a one-minute safety margin. A failed call still consumes its reservation. There is no midnight reset. Cache hits and MET Norway requests consume no slots. Do not clear this table during a deploy or reset it during a provider outage.

Missing D1 bindings, database errors and full capacity skip Open-Meteo and use the existing fallback. Look for quota-unbound, quota-unavailable and quota-exhausted in weather logs. The independent HTML gallery and any external clients calling providers directly are outside this budget. The cap governs Daywise Worker requests and does not guarantee provider availability or replace licensing requirements.

### WP-09 weather

Use the free Open-Meteo endpoint only for eligible non-commercial use with attribution. See [terms](https://open-meteo.com/en/terms). For commercial use arrange a licensed endpoint before launch. The Daywise Pages project already has WEATHER_QUOTA and WEATHER_KV in both environments. No schema change is required. Deploy the updated Pages function and client together. Only Pages may contact Open-Meteo with a shared D1 reservation.

The same D1 statement also enforces 500 reservations per rolling 65 seconds and 4,500 per rolling 3,605 seconds, including dispatch margins. Keep the existing daily budget. These limits cover requests through this service sharing that binding. The forecast reserves three units for 24 variables. Air and city queries reserve one unit each. Partial reservations are retained on failure.

Weather cache v4 includes up to 22 upcoming hours and seven days alongside current conditions. Existing v1 entries expire normally. Forecast times are Unix timestamps rendered in device time. Precipitation probability and UV refer to the hour ending at the displayed time. MET Norway compact supplies hourly temperatures without the extra metrics. Cloud cover and wind control landscape shading and drift. The weather disclosure reads cached data without another provider call.

### WP-10 weather outlook

The same POST endpoint accepts a JSON city search string or [latitude, longitude, "air"] in addition to weather coordinate pairs. City results cache for a day and air readings for two hours. Both require the shared quota binding. Local Vite supports manual coordinates and MET Norway, with estimated ranges from available samples and approximate day boundaries based on longitude. Forecast times use the provider or selected city time zone when available, otherwise device time. AQI and precipitation probabilities are omitted when unavailable. Weather effects, Air & sky, the chart, suggestions and Planner weather can be controlled separately in Appearance. City search affects the forecast only, independently of the daylight location.

### WP-10I–N local weather and location labels

The Vite middleware calls https://daywise-5fe.pages.dev/api/weather with rounded coordinate pairs, city queries or the air flag. It never forwards cookies or authentication headers. Publish the matching Pages Functions with WEATHER_KV and WEATHER_QUOTA for the full response. A missing or incompatible service falls back to MET Norway for forecast reads. Rate limits are respected. City labels are approximate and local search remains available offline after the index loads.

The bundled public/weather-cities.json is adapted from [GeoNames cities15000](https://download.geonames.org/export/dump/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Selected name, country, coordinates rounded to three decimals and timezone, ordered by population. Weather requests round the selected coordinates again to tenths of a degree.

Weather illustrations use locally bundled [Meteocons](https://github.com/basmilius/weather-icons) by Bas Milius, @meteocons/svg-static 0.1.0, MIT. License included in public/weather-icons/LICENSE.txt.
