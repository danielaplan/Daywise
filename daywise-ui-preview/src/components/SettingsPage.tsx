import { detectDeviceTimezone } from "../types/daywise";
import { useActionDialog } from './ActionDialog'
import {
  useEffect,
  useRef,
  useState,
} from "react";

import Icon from "./Icons";
import { neon } from "../lib/neon";
import {
  useLeaveGuard,
  useResumeRefresh,
} from "../lib/workspaceSync";

import "./SettingsPage.css";
import { useAppearance } from "../lib/appearance";
import { LandscapeMotionToggle } from "./LivingLandscape";

// ==========================================
// TYPES
// ==========================================

type SettingsRecord = {
  timezone: string;
  week_starts_on: number;
  updated_at: string;
};

type SettingsPageProps = {
  name: string;

  onPreferences: (
    settings: SettingsRecord | null
  ) => void;

  onSignOut: () => Promise<void>;

  authBusy: boolean;
  authError?: string;
};

type Notice = {
  type: "success" | "error" | "info";
  message: string;
};

const WEEKDAYS = [
  { value: 1, label: "Monday", short: "Mon" },
  { value: 2, label: "Tuesday", short: "Tue" },
  { value: 3, label: "Wednesday", short: "Wed" },
  { value: 4, label: "Thursday", short: "Thu" },
  { value: 5, label: "Friday", short: "Fri" },
  { value: 6, label: "Saturday", short: "Sat" },
  { value: 7, label: "Sunday", short: "Sun" },
];

const COMMON_TIMEZONES = [
  "UTC",
  "Asia/Manila",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Asia/Hong_Kong",
  "Asia/Shanghai",
  "Asia/Taipei",
  "Asia/Bangkok",
  "Asia/Jakarta",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Australia/Sydney",
  "Australia/Perth",
  "Pacific/Auckland",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "America/Vancouver",
];

// ==========================================
// UTILITIES
// ==========================================

function getTimezoneOptions() {
  const zone = detectDeviceTimezone();
  const intl = Intl as typeof Intl & {
    supportedValuesOf?: (
      key: string
    ) => string[];
  };

  let supported: string[] = [];

  try {
    supported =
      intl.supportedValuesOf?.(
        "timeZone"
      ) ?? [];
  } catch {
    // Older browsers use the fallback list.
  }

  return [...new Set([
    ...COMMON_TIMEZONES,
    ...supported,
    ...(zone ? [zone] : []),
  ])].sort();
}

function isValidTimezone(value: string) {
  if (
    !value ||
    value.length > 100
  ) {
    return false;
  }

  try {
    new Intl.DateTimeFormat(
      "en-US",
      { timeZone: value }
    ).format(new Date());

    return true;
  } catch {
    return false;
  }
}

function formatLocalTime(
  timezone: string
) {
  if (!isValidTimezone(timezone)) {
    return "Invalid timezone";
  }

  return new Intl.DateTimeFormat(
    "en-US",
    {
      timeZone: timezone,
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }
  ).format(new Date());
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong.";
}

// ==========================================
// DATABASE READ
// ==========================================

async function readSettings():
  Promise<SettingsRecord | null> {

  const { data, error } = await neon
    .from("user_settings")
    .select(
      "timezone,week_starts_on,updated_at"
    )
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    return null;
  }

  return data as SettingsRecord;
}

// ==========================================
// MAIN COMPONENT
// ==========================================

export default function SettingsPage({
  name,
  onPreferences,
  onSignOut,
  authBusy,
  authError,
}: SettingsPageProps) {

  const { confirm } = useActionDialog()
  const { appearance, setAppearance, persistent } = useAppearance();
  const [record, setRecord] =
    useState<SettingsRecord | null>(null);

  const deviceTimezone = detectDeviceTimezone();
  const [timezone, setTimezone] =
    useState("UTC");

  const [weekStart, setWeekStart] =
    useState(1);

  const [loading, setLoading] =
    useState(true);

  const [ready, setReady] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [reloadKey, setReloadKey] =
    useState(0);

  const [notice, setNotice] =
    useState<Notice | null>(null);

  const [timezoneOptions] =
    useState(getTimezoneOptions);

  const actionLock = useRef(false);

  const [loadedOnce, setLoadedOnce] =
    useState(false);

  const normalizedTimezone =
    timezone.trim();

  const validTimezone =
    isValidTimezone(
      normalizedTimezone
    );

  const validWeekStart =
    Number.isInteger(weekStart) &&
    weekStart >= 1 &&
    weekStart <= 7;

  const dirty =
    record === null ||
    normalizedTimezone !==
      record.timezone ||
    weekStart !==
      Number(record.week_starts_on);

  const hasDraft = loadedOnce && (
    record !== null
      ? dirty
      : (
          normalizedTimezone !== (deviceTimezone ?? "UTC") ||
          weekStart !== 1
        )
  );

  useLeaveGuard(
    "workspace preferences",
    hasDraft,
    busy
  );

  useResumeRefresh(() => {
    if (
      !busy &&
      !loading &&
      !hasDraft &&
      ready
    ) {
      setLoading(true);
      setReady(false);

      setReloadKey(
        value => value + 1
      );
    }
  });

  const orderedWeekdays =
    Array.from(
      { length: 7 },
      (_, index) =>
        WEEKDAYS[
          (weekStart - 1 + index) % 7
        ]
    );

  // ========================================
  // INITIAL LOAD AND RELOAD
  // ========================================

  useEffect(() => {
    let active = true;

    setLoading(true);
    setReady(false);

    void readSettings()
      .then((saved) => {
        if (!active) return;

        setRecord(saved);
        setLoadedOnce(true);

        setTimezone(
          saved?.timezone ??
          (detectDeviceTimezone() ?? "UTC")
        );

        setWeekStart(
          Number(
            saved?.week_starts_on ?? 1
          )
        );

        onPreferences(saved);

        setReady(true);
      })
      .catch((error: unknown) => {
        if (!active) return;

        setNotice({
          type: "error",
          message:
            "Unable to load settings: " +
            errorText(error),
        });
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [reloadKey, onPreferences]);

  // ========================================
  // RELOAD LATEST SETTINGS
  // ========================================

  async function reloadSettings() {
    if (
      actionLock.current ||
      loading
    ) {
      return;
    }

    if (
      hasDraft &&
      !await confirm({
        title: "Reload settings?",
        message: "Your unsaved preferences will be replaced with the latest saved settings.",
        icon: "refresh", cancel: "Keep editing", action: "Discard and reload", destructive: true,
      })
    ) {
      return;
    }

    setNotice(null);
    setReady(false);
    setLoading(true);

    setReloadKey(
      (value) => value + 1
    );
  }

  function resetDraft() {
    if (!record) return;

    setTimezone(record.timezone);

    setWeekStart(
      Number(record.week_starts_on)
    );

    setNotice(null);
  }

  // ========================================
  // SAVE PREFERENCES
  // ========================================

  async function savePreferences() {

    if (
      actionLock.current ||
      !ready ||
      !validTimezone ||
      !validWeekStart ||
      !dirty
    ) {
      return;
    }

    actionLock.current = true;

    setBusy(true);
    setNotice(null);

    const requestedTimezone =
      normalizedTimezone;

    const requestedWeekStart =
      weekStart;

    let mutationAccepted = false;

    try {

      if (record === null) {

        // New account with no saved row.
        // The existing RPC initializes only
        // when settings do not already exist.

        const { error } = await neon.rpc(
          "initialize_user_settings",
          {
            p_timezone:
              requestedTimezone,

            p_week_starts_on:
              requestedWeekStart,
          }
        );

        if (error) {
          throw new Error(
            error.message
          );
        }

      } else {

        // Existing account.
        // Preserve the exact timestamp returned
        // by PostgreSQL for conflict protection.

        const { error } = await neon.rpc(
          "update_user_settings",
          {
            p_timezone:
              requestedTimezone,

            p_week_starts_on:
              requestedWeekStart,

            p_expected_updated_at:
              record.updated_at,
          }
        );

        if (error) {
          throw new Error(
            error.message
          );
        }
      }

      mutationAccepted = true;

      // Read the authoritative stored settings
      // and obtain the new concurrency timestamp.

      const latest =
        await readSettings();

      if (!latest) {
        throw new Error(
          "Saved settings could not be found."
        );
      }

      setRecord(latest);
      setLoadedOnce(true);

      setTimezone(
        latest.timezone
      );

      setWeekStart(
        Number(
          latest.week_starts_on
        )
      );

      // Apply the latest values to Workspace.

      onPreferences(latest);

      setReady(true);

      const valuesMatch =
        latest.timezone ===
          requestedTimezone &&
        Number(latest.week_starts_on) ===
          requestedWeekStart;

      setNotice({
        type: valuesMatch
          ? "success"
          : "info",

        message: valuesMatch
          ? "Your preferences have been saved."
          : "Settings already exist or changed " +
            "elsewhere. The latest saved " +
            "preferences have been loaded.",
      });

    } catch (error) {

      const message =
        errorText(error);

      // Require a fresh record before retrying.
      // Keep the unsaved form values visible.

      setReady(false);

      if (
        /settings changed or unavailable/i
          .test(message)
      ) {
        setNotice({
          type: "error",

          message:
            "Your settings changed elsewhere. " +
            "Your edit was not saved. Reload " +
            "the latest preferences before " +
            "trying again.",
        });
      } else {
        setNotice({
          type: "error",

          message:
            (
              mutationAccepted
                ? "The save was accepted, but " +
                  "reloading failed. "
                : "Unable to confirm the save. "
            ) +
            message +
            " Reload latest before retrying.",
        });
      }

    } finally {

      actionLock.current = false;

      setBusy(false);
    }
  }

  // ========================================
  // SIGN OUT
  // ========================================

  async function handleSignOut() {
    if (authBusy || busy) return;

    try {
      await onSignOut();
    } catch (error) {
      setNotice({
        type: "error",
        message: errorText(error),
      });
    }
  }

  // ========================================
  // PAGE
  // ========================================

  return (
    <section className="dw-settings">

      <header className="ds-header">
        <div>
          <p className="ds-eyebrow">
            YOUR PRIVATE WORKSPACE
          </p>

          <h1>Settings</h1>

          <p className="ds-muted">
            Personalize your Daywise experience.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          disabled={
            loading ||
            busy ||
            authBusy
          }
          onClick={reloadSettings}
        >
          Reload latest
        </button>
      </header>

      {notice && (
        <div
          className={
            "ds-notice " +
            notice.type
          }
          role={
            notice.type === "error"
              ? "alert"
              : "status"
          }
        >
          {notice.message}
        </div>
      )}

      {/* ACCOUNT */}

      <section className="ds-card">

        <h2>Account</h2>

        <div className="ds-account">

          <div className="ds-avatar">
            {
              name.trim()[0]
                ?.toUpperCase() || "U"
            }
          </div>

          <div className="ds-account-info">
            <strong>
              {name || "Your account"}
            </strong>

            <p className="ds-muted">
              Signed in with Google
            </p>
          </div>

          <span className="ds-private">
            <Icon
              name="shield"
              size={16}
            />
            Private
          </span>
        </div>

      </section>

      <section className="ds-card">
        <h2>Appearance</h2>
        <p className="ds-muted">Choose how Daywise looks in this browser. Changes apply immediately.</p>
        <div className="ds-field">
          <label htmlFor="ds-appearance">Theme</label>
          <select id="ds-appearance" value={appearance} onChange={(event) => {
            const value = event.target.value;
            if (value === "light" || value === "dark" || value === "system") setAppearance(value);
          }}>
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
          <LandscapeMotionToggle />
          <p className="ds-muted" role="status">{persistent ? "Saved on this browser, independently of workspace preferences." : "Browser storage is unavailable. This choice may reset on refresh."}</p>
        </div>
      </section>

      {/* WORKSPACE PREFERENCES */}

      <section
        className="ds-card"
        aria-busy={loading || busy}
      >

        <h2>
          Workspace preferences
        </h2>

        <p className="ds-muted">
          Choose how Daywise organizes
          your dates and calendar.
        </p>

        {loading ? (

          <div className="ds-loading">
            Loading your saved preferences...
          </div>

        ) : (

          <form
            className="ds-form"
            onSubmit={(event) => {
              event.preventDefault();

              void savePreferences();
            }}
          >

            {record === null && ready && (
              <div
                className="ds-notice info"
                role="status"
              >
                Set up your workspace preferences
                to get started.
              </div>
            )}

            <div className="ds-field">

              <label htmlFor="ds-timezone">
                Timezone
              </label>

              <input
                id="ds-timezone"
                type="text"
                list="daywise-timezones"
                value={timezone}
                maxLength={100}
                autoComplete="off"
                spellCheck={false}
                disabled={
                  busy ||
                  !ready
                }
                aria-invalid={
                  !validTimezone
                }
                aria-describedby={
                  "ds-timezone-help"
                }
                onChange={(event) =>
                  setTimezone(
                    event.target.value
                  )
                }
                placeholder="Asia/Manila"
              />

              <datalist
                id="daywise-timezones"
              >
                {timezoneOptions.map(
                  (option) => (
                    <option
                      key={option}
                      value={option}
                    />
                  )
                )}
              </datalist>

              <div
                id="ds-timezone-help"
                className={
                  validTimezone
                    ? "ds-muted"
                    : "ds-validation"
                }
              >
                {validTimezone
                  ? formatLocalTime(
                      normalizedTimezone
                    )
                  : "Enter a recognized timezone, " +
                    "such as Asia/Manila or UTC."}
              </div>

              <button
                type="button"
                className="text-link ds-device"
                disabled={busy || !ready || !deviceTimezone}
                onClick={() => deviceTimezone && setTimezone(deviceTimezone)}
              >
                <Icon name="clock" size={14} />
                {deviceTimezone
                  ? `Use device timezone (${deviceTimezone})`
                  : "Device timezone unavailable"}
              </button>

              {record && deviceTimezone && record.timezone !== deviceTimezone && (
                <p className="ds-muted">
                  My Day uses your saved timezone ({record.timezone}). To match this
                  device, choose Use device timezone, then Save preferences.
                </p>
              )}

              <p className="ds-muted">
                This affects daily task dates,
                habit check-ins, calendar dates,
                and activity reports.
              </p>

            </div>

            <div className="ds-separator" />

            <div className="ds-field">

              <label htmlFor="ds-week-start">
                First day of the week
              </label>

              <select
                id="ds-week-start"
                value={weekStart}
                disabled={
                  busy ||
                  !ready
                }
                onChange={(event) =>
                  setWeekStart(
                    Number(
                      event.target.value
                    )
                  )
                }
              >
                {WEEKDAYS.map((day) => (
                  <option
                    key={day.value}
                    value={day.value}
                  >
                    {day.label}
                  </option>
                ))}
              </select>

              <p className="ds-muted">
                Calendar week preview
              </p>

              <div className="ds-week-preview">
                {orderedWeekdays.map(
                  (day, index) => (
                    <div
                      key={day.value}
                      className={
                        "ds-week-day" +
                        (
                          index === 0
                            ? " selected"
                            : ""
                        )
                      }
                    >
                      {day.short}
                    </div>
                  )
                )}
              </div>

              <p className="ds-muted">
                This determines the first
                column of your Planner calendar.
              </p>
            </div>

            <div className="ds-separator" />

            <div className="ds-save-status">
              {record === null
                ? "Preferences not initialized"
                : dirty
                  ? "Unsaved changes"
                  : "All changes saved"}
            </div>

            <div className="ds-actions">

              {record && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={
                    busy ||
                    !ready ||
                    !dirty
                  }
                  onClick={resetDraft}
                >
                  Discard changes
                </button>
              )}

              <button
                type="submit"
                className="btn btn-primary"
                disabled={
                  busy ||
                  !ready ||
                  !validTimezone ||
                  !validWeekStart ||
                  !dirty
                }
              >
                {busy
                  ? "Please wait..."
                  : record === null
                    ? "Initialize preferences"
                    : "Save preferences"}
              </button>

            </div>

          </form>
        )}

      </section>

      {/* PRIVACY AND ACCOUNT */}

      <section className="ds-card">

        <h2>
          Privacy and account
        </h2>

        <div className="ds-privacy">

          <Icon
            name="shield"
            size={22}
          />

          <div>
            <strong>
              Your private workspace
            </strong>

            <p className="ds-muted">
              Tasks, notes, habits, and focus
              sessions are scoped to your
              signed-in account.
            </p>
          </div>

        </div>

        <div className="ds-separator" />

        {authError && (
          <div
            className="ds-notice error"
            role="alert"
          >
            {authError}
          </div>
        )}

        <div className="ds-signout-row">

          <div>
            <strong>Sign out</strong>

            <p className="ds-muted">
              End your current Daywise session.
              Your saved records remain in
              your workspace.
            </p>
          </div>

          <button
            type="button"
            className="ds-signout"
            disabled={
              authBusy ||
              busy
            }
            onClick={() =>
              void handleSignOut()
            }
          >
            <Icon
              name="log-out"
              size={16}
            />

            {authBusy
              ? "Signing out..."
              : "Sign out"}
          </button>

        </div>

      </section>

      <p className="ds-footer">
        Daywise · Your day. Your priorities.
        Your progress.
      </p>

    </section>
  );
}
