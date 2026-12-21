import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { neon } from "../lib/neon";
import {
  useLeaveGuard,
  useResumeRefresh,
} from "../lib/workspaceSync";

type FocusSession = {
  id: string;
  target_minutes: number;
  status: "running" | "completed" | "canceled";
  started_at: string;
  target_ends_at: string;
  ended_at: string | null;
  version: number;
};

type FocusPageProps = {
  timezone?: string;
};

type Notice = {
  text: string;
  error: boolean;
};

type Probe =
  | "invalid"
  | "duplicate"
  | "early"
  | "stale";

const SESSION_COLUMNS =
  "id,target_minutes,status,started_at,target_ends_at,ended_at,version";

const PRESETS = [1, 15, 25, 50];

function formatCountdown(seconds: number) {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const remaining = safe % 60;

  return (
    String(minutes).padStart(2, "0") +
    ":" +
    String(remaining).padStart(2, "0")
  );
}

function formatSessionDate(
  value: string,
  timezone: string
) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong.";
}

const css = `
.dw-focus {
  max-width: 1150px;
  margin: 0 auto;
  padding: 32px 24px 90px;
  color: var(--dw-text);
}

.dw-focus * {
  box-sizing: border-box;
}

.dw-focus button,
.dw-focus input {
  font: inherit;
}

.dw-focus button {
  cursor: pointer;
}

.dw-focus button:disabled {
  opacity: .5;
  cursor: not-allowed;
}

.df-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 24px;
}

.df-eyebrow {
  color: var(--dw-primary);
  font-size: 11px;
  letter-spacing: .14em;
  font-weight: 800;
}

.df-header h1 {
  font-size: 30px;
  margin: 6px 0;
}

.df-muted {
  font-size: 13px;
  color: var(--dw-text-muted);
  line-height: 1.6;
}

.df-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}

.df-card {
  background: #fff;
  border: 1px solid var(--dw-border);
  border-radius: 16px;
  padding: 24px;
  box-shadow: 0 2px 8px #18274704;
}

.df-timer-card {
  text-align: center;
}

.df-section-title {
  font-size: 16px;
  font-weight: 700;
  margin: 0 0 8px;
}

.df-presets {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 20px 0 12px;
}

.df-preset {
  border: 1px solid var(--dw-border);
  border-radius: 9px;
  background: var(--dw-surface-soft);
  color: #52617c;
  padding: 10px 14px;
  font-size: 13px;
}

.df-preset.selected {
  background: var(--dw-primary);
  color: white;
  border-color: var(--dw-primary);
}

.df-custom {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  font-size: 13px;
  color: var(--dw-text-muted);
}

.df-custom input {
  width: 82px;
  border: 1px solid var(--dw-border);
  border-radius: 8px;
  padding: 8px;
  text-align: center;
  color: var(--dw-text);
  background: white;
}

.df-ring {
  width: 250px;
  max-width: 100%;
  aspect-ratio: 1;
  margin: 24px auto;
  position: relative;
}

.df-ring svg {
  display: block;
  width: 100%;
  height: 100%;
}

.df-clock-content {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
}

.df-clock {
  font-size: clamp(35px, 7vw, 48px);
  font-weight: 700;
  letter-spacing: -.05em;
  font-variant-numeric: tabular-nums;
}

.df-actions {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
  margin: 15px 0;
}

.df-primary {
  border: 0;
  background: var(--dw-primary);
  color: #fff;
  border-radius: 9px;
  padding: 12px 22px;
  font-weight: 700;
}

.df-secondary {
  border: 1px solid var(--dw-border);
  background: #fff;
  color: #46516c;
  border-radius: 9px;
  padding: 11px 15px;
}

.df-danger {
  border: 1px solid #ebd5d9;
  background: #fff5f5;
  color: #af4351;
  border-radius: 9px;
  padding: 11px 15px;
}

.df-session-info {
  font-size: 12px;
  color: var(--dw-text-muted);
  margin-top: 15px;
}

.df-history-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid #eef0f5;
  padding: 15px 0;
}

.df-history-item:last-child {
  border-bottom: 0;
}

.df-history-title {
  font-size: 14px;
  font-weight: 700;
  margin-bottom: 3px;
}

.df-status {
  border-radius: 20px;
  padding: 5px 9px;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.df-status.completed {
  background: #eaf7ee;
  color: #347f53;
}

.df-status.canceled {
  background: #f1f2f6;
  color: var(--dw-text-muted);
}

.df-empty {
  padding: 35px 10px;
  text-align: center;
  color: var(--dw-text-muted);
  font-size: 13px;
  line-height: 1.7;
}

.df-notice {
  background: var(--dw-primary-soft);
  color: var(--dw-primary-hover);
  padding: 13px 15px;
  border-radius: 10px;
  margin-bottom: 18px;
  font-size: 13px;
  overflow-wrap: anywhere;
}

.df-notice.error {
  background: #fff1ef;
  color: #a53e38;
}

.df-test-panel {
  margin-top: 20px;
  border: 1px dashed #cbd2e6;
  border-radius: 12px;
  padding: 16px;
  background: #fafbfe;
}

.df-test-panel summary {
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  color: #53619c;
}

.df-test-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.df-test-buttons button {
  font-size: 12px;
}

@media (max-width: 800px) {
  .df-layout {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 600px) {
  .dw-focus {
    padding: 20px 14px 100px;
  }

  .df-header h1 {
    font-size: 25px;
  }

  .df-card {
    padding: 18px;
  }

  .df-ring {
    width: 220px;
  }

  .df-preset {
    padding: 9px 12px;
  }
}
`;

export default function FocusPage({
  timezone = "UTC",
}: FocusPageProps) {
  const [duration, setDuration] = useState("25");

  const [active, setActive] =
    useState<FocusSession | null>(null);

  const [history, setHistory] =
    useState<FocusSession[]>([]);

  const [now, setNow] = useState(Date.now());

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  const [notice, setNotice] =
    useState<Notice | null>(null);

  // Prevent overlapping requests in this page.
  const actionLock = useRef(false);

  // Avoid repeating automatic completion requests
  // for the same session version.
  const attemptedCompletion = useRef("");

  useLeaveGuard(
    "Focus request",
    false,
    busy
  );

  const minutes = Number(duration);

  const validDuration =
    Number.isInteger(minutes) &&
    minutes >= 1 &&
    minutes <= 120;

  const targetSeconds = active
    ? active.target_minutes * 60
    : validDuration
      ? minutes * 60
      : 0;

  const remainingSeconds = active
    ? Math.min(
        targetSeconds,
        Math.max(
          0,
          Math.ceil(
            (new Date(active.target_ends_at).getTime() -
              now) / 1000
          )
        )
      )
    : targetSeconds;

  const remainingRatio = targetSeconds > 0
    ? remainingSeconds / targetSeconds
    : 0;

  const circumference = 2 * Math.PI * 90;

  // ==========================================
  // LOAD PRIVATE SESSION DATA
  // ==========================================

  const loadSessions = useCallback(async () => {
    const [activeResult, historyResult] =
      await Promise.all([
        neon
          .from("focus_sessions")
          .select(SESSION_COLUMNS)
          .eq("status", "running")
          .maybeSingle(),

        neon
          .from("focus_sessions")
          .select(SESSION_COLUMNS)
          .neq("status", "running")
          .order("started_at", {
            ascending: false,
          })
          .limit(50),
      ]);

    if (activeResult.error) {
      throw new Error(activeResult.error.message);
    }

    if (historyResult.error) {
      throw new Error(historyResult.error.message);
    }

    setActive(
      (activeResult.data ?? null) as FocusSession | null
    );

    setHistory(
      (historyResult.data ?? []) as FocusSession[]
    );

    setNow(Date.now());
    setReady(true);
  }, []);

  // ==========================================
  // REQUEST HANDLER
  // ==========================================

  const runAction = useCallback(
    async (work: () => Promise<string>) => {
      if (actionLock.current) return;

      actionLock.current = true;
      setBusy(true);
      setNotice(null);

      let result: Notice | null = null;

      try {
        const text = await work();

        if (text) {
          result = { text, error: false };
        }
      } catch (error) {
        result = {
          text: errorText(error),
          error: true,
        };
      }

      // Always reload, including after a conflict.
      try {
        await loadSessions();
      } catch (error) {
        setReady(false);

        result = {
          text:
            (result ? result.text + " " : "") +
            "Unable to reload sessions: " +
            errorText(error) +
            " Use Refresh before trying again.",
          error: true,
        };
      } finally {
        setNotice(result);
        setBusy(false);
        setLoading(false);
        actionLock.current = false;
      }
    },
    [loadSessions]
  );

  useEffect(() => {
    void runAction(async () => "");
  }, [runAction]);

  // ==========================================
  // COUNTDOWN
  // ==========================================

  useEffect(() => {
    if (!active) return;

    setNow(Date.now());

    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 250);

    function updateClock() {
      setNow(Date.now());
    }

    document.addEventListener(
      "visibilitychange",
      updateClock
    );

    window.addEventListener("focus", updateClock);

    return () => {
      window.clearInterval(timer);

      document.removeEventListener(
        "visibilitychange",
        updateClock
      );

      window.removeEventListener(
        "focus",
        updateClock
      );
    };
  }, [active]);

  // ==========================================
  // START SESSION
  // ==========================================

  async function startSession() {
    if (!validDuration || active || !ready) return;

    await runAction(async () => {
      const { data, error } = await neon.rpc(
        "start_focus_session",
        {
          p_target_minutes: minutes,
        }
      );

      if (error) {
        throw new Error(error.message);
      }

      if (typeof data !== "string") {
        throw new Error(
          "Unexpected session ID. Check the refreshed data."
        );
      }

      return "Focus session started.";
    });
  }

  // ==========================================
  // COMPLETE SESSION
  // ==========================================

  const completeSession = useCallback(
    async (session: FocusSession) => {
      await runAction(async () => {
        const { data, error } = await neon.rpc(
          "complete_focus_session",
          {
            p_session_id: session.id,
            p_expected_version: session.version,
          }
        );

        if (error) {
          throw new Error(error.message);
        }

        if (
          Number(data) !== Number(session.version) + 1
        ) {
          throw new Error(
            "Unexpected saved session version."
          );
        }

        return "Focus session completed. Great work!";
      });
    },
    [runAction]
  );

  // Automatically finalize expired sessions,
  // including sessions recovered after refresh.

  useEffect(() => {
    if (
      !active ||
      !ready ||
      busy ||
      loading ||
      remainingSeconds > 0
    ) {
      return;
    }

    const key = `${active.id}:${active.version}`;

    if (attemptedCompletion.current === key) {
      return;
    }

    attemptedCompletion.current = key;

    void completeSession(active);
  }, [
    active,
    ready,
    busy,
    loading,
    remainingSeconds,
    completeSession,
  ]);

  // ==========================================
  // CANCEL SESSION
  // ==========================================

  async function cancelSession() {
    if (!active || !ready) return;

    const session = active;

    const confirmed = window.confirm(
      "End this focus session early? " +
      "It will be saved as canceled."
    );

    if (!confirmed) return;

    await runAction(async () => {
      const { data, error } = await neon.rpc(
        "cancel_focus_session",
        {
          p_session_id: session.id,
          p_expected_version: session.version,
        }
      );

      if (error) {
        throw new Error(error.message);
      }

      if (
        Number(data) !== Number(session.version) + 1
      ) {
        throw new Error(
          "Unexpected saved session version."
        );
      }

      return "Focus session canceled and saved in history.";
    });
  }

  // ==========================================
  // REFRESH SERVER DATA
  // ==========================================

  async function refreshSessions() {
    await runAction(async () => {
      return "Latest focus sessions loaded.";
    });
  }

  useResumeRefresh(() => {
    if (
      !loading &&
      !actionLock.current
    ) {
      void runAction(async () => "");
    }
  });

  // ==========================================
  // DEVELOPMENT-ONLY SECURITY TESTS
  // ==========================================

  async function runProbe(kind: Probe) {
    if (!import.meta.env.DEV || !ready) return;

    if (
      (kind === "duplicate" || kind === "early") &&
      !active
    ) {
      return;
    }

    const session = active;

    const finished = history.find(
      (item) => item.status === "completed"
    );

    if (kind === "stale" && !finished) return;

    await runAction(async () => {
      let expectedCode = "";
      let expectedMessage = "";

      let received:
        | { code?: string; message: string }
        | null = null;

      if (kind === "invalid") {
        const { error } = await neon.rpc(
          "start_focus_session",
          { p_target_minutes: 0 }
        );

        received = error;
        expectedCode = "22023";
        expectedMessage = "Invalid focus duration";
      }

      if (kind === "duplicate" && session) {
        const { error } = await neon.rpc(
          "start_focus_session",
          { p_target_minutes: 25 }
        );

        received = error;
        expectedCode = "P0001";
        expectedMessage =
          "A focus session is already running";
      }

      if (kind === "early" && session) {
        const { error } = await neon.rpc(
          "complete_focus_session",
          {
            p_session_id: session.id,
            p_expected_version: session.version,
          }
        );

        received = error;
        expectedCode = "P0001";
        expectedMessage =
          "Session changed, unavailable, or not yet finished";
      }

      if (kind === "stale" && finished) {
        const { error } = await neon.rpc(
          "complete_focus_session",
          {
            p_session_id: finished.id,
            p_expected_version:
              Number(finished.version) - 1,
          }
        );

        received = error;
        expectedCode = "P0001";
        expectedMessage =
          "Session changed, unavailable, or not yet finished";
      }

      if (!received) {
        throw new Error(
          "FAIL: The test request unexpectedly succeeded. " +
          "Inspect the refreshed session data."
        );
      }

      if (
        received.code !== expectedCode ||
        !received.message.includes(expectedMessage)
      ) {
        throw new Error(
          "INCONCLUSIVE: Unexpected error: " +
          received.message
        );
      }

      return (
        "PASS: Database rejected the request — " +
        received.message
      );
    });
  }

  // ==========================================
  // PAGE
  // ==========================================

  return (
    <section className="dw-focus">
      <style>{css}</style>

      <header className="df-header">
        <div>
          <div className="df-eyebrow">
            INTENTIONAL PRODUCTIVITY
          </div>

          <h1>Focus</h1>

          <div className="df-muted">
            Make time for what matters.
          </div>
        </div>

        <button
          type="button"
          className="df-secondary"
          disabled={busy || loading}
          onClick={() => void refreshSessions()}
        >
          Refresh
        </button>
      </header>

      {notice && (
        <div
          className={
            "df-notice" +
            (notice.error ? " error" : "")
          }
          role={notice.error ? "alert" : "status"}
        >
          {notice.text}
        </div>
      )}

      {loading ? (
        <div className="df-card df-empty">
          Loading your focus sessions...
        </div>
      ) : (
        <div className="df-layout">
          <section className="df-card df-timer-card">
            <h2 className="df-section-title">
              {active
                ? "Focus in progress"
                : "Start a focus session"}
            </h2>

            <div className="df-muted">
              {active
                ? "Stay present. Give yourself time."
                : "Choose how long you want to focus."}
            </div>

            <div className="df-presets">
              {PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={
                    "df-preset" +
                    (
                      (active?.target_minutes ?? minutes)
                        === preset
                        ? " selected"
                        : ""
                    )
                  }
                  disabled={Boolean(active) || busy}
                  onClick={() =>
                    setDuration(String(preset))
                  }
                >
                  {preset} min
                </button>
              ))}
            </div>

            <label className="df-custom">
              Duration

              <input
                type="number"
                min={1}
                max={120}
                step={1}
                value={
                  active
                    ? active.target_minutes
                    : duration
                }
                disabled={Boolean(active) || busy}
                onChange={(event) =>
                  setDuration(event.target.value)
                }
                aria-label="Focus duration in minutes"
              />

              minutes
            </label>

            {!active && !validDuration && (
              <p className="df-muted">
                Enter a whole number from 1 to 120.
              </p>
            )}

            <div className="df-ring">
              <svg viewBox="0 0 210 210">
                <circle
                  cx="105"
                  cy="105"
                  r="90"
                  fill="none"
                  stroke="#e7eaf3"
                  strokeWidth="7"
                />

                <circle
                  cx="105"
                  cy="105"
                  r="90"
                  fill="none"
                  stroke="var(--dw-primary)"
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={
                    circumference *
                    (1 - remainingRatio)
                  }
                  transform="rotate(-90 105 105)"
                  style={{
                    transition:
                      "stroke-dashoffset .25s linear",
                  }}
                />
              </svg>

              <div className="df-clock-content">
                <div
                  className="df-clock"
                  role="timer"
                  aria-label="Time remaining"
                >
                  {formatCountdown(remainingSeconds)}
                </div>

                <div className="df-muted">
                  {active
                    ? remainingSeconds === 0
                      ? "Time elapsed"
                      : "Time remaining"
                    : "Ready to focus"}
                </div>
              </div>
            </div>

            <div className="df-actions">
              {!active ? (
                <button
                  type="button"
                  className="df-primary"
                  disabled={
                    busy ||
                    !ready ||
                    !validDuration
                  }
                  onClick={() =>
                    void startSession()
                  }
                >
                  {busy
                    ? "Please wait..."
                    : "Start focus"}
                </button>
              ) : (
                <>
                  {remainingSeconds === 0 ? (
                    <button
                      type="button"
                      className="df-primary"
                      disabled={busy || !ready}
                      onClick={() =>
                        void completeSession(active)
                      }
                    >
                      {busy
                        ? "Saving..."
                        : "Complete session"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="df-danger"
                      disabled={busy || !ready}
                      onClick={() =>
                        void cancelSession()
                      }
                    >
                      Cancel session
                    </button>
                  )}
                </>
              )}
            </div>

            {active ? (
              <div className="df-session-info">
                <div>
                  Started:{" "}
                  {formatSessionDate(
                    active.started_at,
                    timezone
                  )}
                </div>

                <div>
                  Target end:{" "}
                  {formatSessionDate(
                    active.target_ends_at,
                    timezone
                  )}
                </div>

                <div>
                  Version {active.version}
                </div>

                <p>
                  Your session is saved and can recover
                  after a page refresh.
                </p>
              </div>
            ) : (
              <div className="df-muted">
                One session. One intention.
              </div>
            )}
          </section>

          <section className="df-card">
            <h2 className="df-section-title">
              Session history
            </h2>

            <div className="df-muted">
              Your 50 most recent finished sessions.
            </div>

            {history.length === 0 ? (
              <div className="df-empty">
                No finished sessions yet.
                <br />
                Your focus journey starts here.
              </div>
            ) : (
              history.map((session) => (
                <article
                  className="df-history-item"
                  key={session.id}
                >
                  <div>
                    <div className="df-history-title">
                      {session.target_minutes}-minute focus
                    </div>

                    <div className="df-muted">
                      {formatSessionDate(
                        session.started_at,
                        timezone
                      )}
                    </div>

                    <div className="df-muted">
                      Version {session.version}
                    </div>
                  </div>

                  <span
                    className={
                      "df-status " + session.status
                    }
                  >
                    {session.status === "completed"
                      ? "Completed"
                      : "Canceled"}
                  </span>
                </article>
              ))
            )}
          </section>
        </div>
      )}

      {import.meta.env.DEV && !loading && (
        <details className="df-test-panel">
          <summary>
            Development security tests
          </summary>

          <p className="df-muted">
            Use disposable test sessions only.
            These buttons deliberately send invalid
            requests to verify database protection.
            They are excluded from production builds.
          </p>

          <div className="df-test-buttons">
            <button
              className="df-secondary"
              disabled={busy || !ready}
              onClick={() =>
                void runProbe("invalid")
              }
            >
              Test invalid duration
            </button>

            <button
              className="df-secondary"
              disabled={busy || !ready || !active}
              onClick={() =>
                void runProbe("duplicate")
              }
            >
              Test duplicate session
            </button>

            <button
              className="df-secondary"
              disabled={
                busy ||
                !ready ||
                !active ||
                remainingSeconds <= 5
              }
              onClick={() =>
                void runProbe("early")
              }
            >
              Test early completion
            </button>

            <button
              className="df-secondary"
              disabled={
                busy ||
                !ready ||
                !history.some(
                  (session) =>
                    session.status === "completed"
                )
              }
              onClick={() =>
                void runProbe("stale")
              }
            >
              Test stale completion
            </button>
          </div>
        </details>
      )}
    </section>
  );
}
