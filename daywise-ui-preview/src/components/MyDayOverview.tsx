import AnimatedClock from "./AnimatedClock";
import {
  useCallback,
  useEffect,
  useState,
} from "react";

import Icon from "./Icons";
import { sessionDuration, formatAggregateDuration, formatCountdown } from "../lib/focusDuration";
import { neon } from "../lib/neon";
import { dateInTimeZone } from "../types/daywise";
import "./MyDayOverview.css";

// ==========================================
// TYPES
// ==========================================

type Props = {
  timezone: string;
  onHabits: () => void;
  onFocus: () => void;
};

type HabitRow = {
  id: string;
  name: string;
};

type CheckinRow = {
  habit_id: string;
  checkin_date: string;
};

type HabitPreview = {
  id: string;
  name: string;
  completed: boolean;
};

type HabitSummary = {
  total: number;
  completed: number;
  percent: number;
  previews: HabitPreview[];
  week: { day: string; active: boolean }[];
  streak: number;
};

type ActiveFocus = {
  id: string;
  target_minutes: number;
  started_at: string;
  target_ends_at: string;
};

type QueryState<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "success"; data: T };

type PageResult = {
  data: unknown;
  error: { message: string } | null;
};

const PAGE_SIZE = 200;

// ==========================================
// PAGINATED READS
// ==========================================

async function readPages<T>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<PageResult>
): Promise<T[]> {
  const rows: T[] = [];

  let offset = 0;

  while (true) {
    const result = await fetchPage(
      offset,
      offset + PAGE_SIZE - 1
    );

    if (result.error) {
      throw new Error(result.error.message);
    }

    const page = result.data ?? [];

    if (!Array.isArray(page)) {
      throw new Error(
        "Unexpected database response."
      );
    }

    rows.push(...(page as T[]));

    if (page.length < PAGE_SIZE) {
      return rows;
    }

    offset += page.length;
  }
}

// ==========================================
// LOAD TODAY'S HABIT SUMMARY
// ==========================================

async function loadHabitSummary(
  today: string
): Promise<HabitSummary> {
  const [habits, checkins] =
    await Promise.all([
      readPages<HabitRow>((from, to) =>
        neon
          .from("habits")
          .select("id,name")
          .order("id", {
            ascending: true,
          })
          .range(from, to)
      ),

      readPages<CheckinRow>((from, to) =>
        neon
          .from("habit_checkins")
          .select("habit_id,checkin_date")
          .lte("checkin_date", today)
          .order("checkin_date", { ascending: false })
          .order("habit_id", {
            ascending: true,
          })
          .range(from, to)
      ),
    ]);

  const completedIds = new Set(
    checkins.filter(row => row.checkin_date === today).map(
      (checkin) => checkin.habit_id
    )
  );

  const activeDays = new Set(checkins.map(row => row.checkin_date));
  const monday = offsetDay(today, -((new Date(today).getUTCDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = offsetDay(monday, i);
    return { day, active: activeDays.has(day) };
  });
  let streak = 0;
  const last = activeDays.has(today) ? today : offsetDay(today, -1);
  while (activeDays.has(offsetDay(last, -streak))) streak++;

  const previews = habits
    .map((habit) => ({
      id: habit.id,
      name: habit.name,
      completed: completedIds.has(habit.id),
    }))
    .sort((a, b) =>
      a.name.localeCompare(b.name)
    );

  const total = previews.length;

  const completed = previews.filter(
    (habit) => habit.completed
  ).length;

  const percent =
    total > 0
      ? Math.round(completed / total * 100)
      : 0;

  return {
    total,
    completed,
    percent,
    week, streak,
    previews: previews.slice(0, 3),
  };
}

// ==========================================
// LOAD ACTIVE FOCUS SESSION
// ==========================================

async function loadActiveFocus():
  Promise<ActiveFocus | null> {
  const { data, error } = await neon
    .from("focus_sessions")
    .select(
      "id,target_minutes,started_at,target_ends_at"
    )
    .eq("status", "running")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? null) as ActiveFocus | null;
}

// ==========================================
// INDEPENDENT QUERY STATE
// ==========================================

function useOverviewQuery<T>(
  load: () => Promise<T>,
  revision: number
): QueryState<T> {
  const [state, setState] =
    useState<QueryState<T>>({
      status: "loading",
    });

  useEffect(() => {
    let active = true;

    setState({
      status: "loading",
    });

    void load()
      .then((data) => {
        if (!active) return;

        setState({
          status: "success",
          data,
        });
      })
      .catch((error: unknown) => {
        if (!active) return;

        setState({
          status: "error",
          message:
            error instanceof Error
              ? error.message
              : "Unable to load overview.",
        });
      });

    return () => {
      active = false;
    };
  }, [load, revision]);

  return state;
}

// ==========================================
// TIMER UTILITIES
// ==========================================

function offsetDay(day: string, offset: number) {
  return new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10);
}

async function loadFocusTotals(today: string, timezone: string) {
  const sessions = await readPages<ActiveFocus>((from, to) =>
    neon.from("focus_sessions").select("id,target_minutes,started_at,target_ends_at")
      .eq("status", "completed")
      .gte("target_ends_at", offsetDay(today, -1) + "T00:00:00Z")
      .lt("target_ends_at", offsetDay(today, 2) + "T00:00:00Z")
      .order("target_ends_at", { ascending: true }).order("id", { ascending: true })
      .range(from, to)
  );
  const finished = sessions.filter(row => dateInTimeZone(timezone, new Date(row.target_ends_at)) === today);
  return { count: finished.length, seconds: finished.reduce((sum, row) => sum + sessionDuration(row), 0) };
}

function getRemainingSeconds(
  session: ActiveFocus,
  now: number
) {
  const target = new Date(
    session.target_ends_at
  ).getTime();

  const remaining = Math.ceil(
    (target - now) / 1000
  );

  return Math.min(
    sessionDuration(session),
    Math.max(0, remaining)
  );
}

// ==========================================
// MAIN COMPONENT
// ==========================================

export default function MyDayOverview({
  timezone,
  onHabits,
  onFocus,
}: Props) {
  const [now, setNow] = useState(
    () => Date.now()
  );

  const [revision, setRevision] =
    useState(0);

  const today = dateInTimeZone(
    timezone,
    new Date(now)
  );

  const habitLoader = useCallback(
    () => loadHabitSummary(today),
    [today]
  );

  const habits = useOverviewQuery(
    habitLoader,
    revision
  );

  const focus = useOverviewQuery(
    loadActiveFocus,
    revision
  );

  // ========================================
  // LOCAL CLOCK AND REFRESH BEHAVIOR
  // ========================================

  useEffect(() => {
    let refreshTimer:
      ReturnType<typeof setTimeout>
      | undefined;

    const clockTimer = window.setInterval(
      () => setNow(Date.now()),
      1000
    );

    function refreshOnReturn() {
      if (document.hidden) return;

      setNow(Date.now());

      // Combine focus and visibility events
      // into a single refresh.

      if (refreshTimer !== undefined) {
        window.clearTimeout(refreshTimer);
      }

      refreshTimer = window.setTimeout(
        () => {
          setRevision(
            (value) => value + 1
          );
        },
        300
      );
    }

    window.addEventListener(
      "focus",
      refreshOnReturn
    );

    window.addEventListener(
      "online",
      refreshOnReturn
    );

    document.addEventListener(
      "visibilitychange",
      refreshOnReturn
    );

    return () => {
      window.clearInterval(clockTimer);

      if (refreshTimer !== undefined) {
        window.clearTimeout(refreshTimer);
      }

      window.removeEventListener(
        "focus",
        refreshOnReturn
      );

      window.removeEventListener(
        "online",
        refreshOnReturn
      );

      document.removeEventListener(
        "visibilitychange",
        refreshOnReturn
      );
    };
  }, []);

  function refresh() {
    setNow(Date.now());
    setRevision((value) => value + 1);
  }

  const [minutes, setMinutes] = useState(25);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState(false);
  const totals = useOverviewQuery(useCallback(() => loadFocusTotals(today, timezone), [today, timezone]), revision);

  async function startTimer() {
    if (starting || focus.status !== "success" || focus.data) return;
    setStarting(true);
    setStartError(false);
    try {
      const { error, data } = await neon.rpc("start_focus_session", { p_target_minutes: minutes });
      if (error || typeof data !== "string") throw new Error();
      refresh();
    } catch {
      setStartError(true);
      refresh();
    } finally {
      setStarting(false);
    }
  }

  const activeFocus =
    focus.status === "success"
      ? focus.data
      : null;

  const remainingSeconds = activeFocus
    ? getRemainingSeconds(
        activeFocus,
        now
      )
    : minutes * 60;

  const expired =
    activeFocus !== null &&
    remainingSeconds === 0;

  const focusProgress = activeFocus
    ? Math.min(
        100,
        Math.max(
          0,
          100 -
            (
              remainingSeconds /
              sessionDuration(activeFocus)
            ) * 100
        )
      )
    : 0;

  const habitData =
    habits.status === "success"
      ? habits.data
      : null;

  // ========================================
  // DASHBOARD OVERVIEW
  // ========================================

  return (
    <aside className="dashboard-aside">

      {/* FOCUS CARD */}

      <section
        className="focus-preview md-focus-card"
        aria-label="Focus overview"
      >
        <div className="focus-top">
          <span>
            <Icon name="timer" size={16} />
            Focus timer
          </span>

          <span>
            {focus.status === "loading"
              ? "Loading"
              : focus.status === "error"
                ? "Unavailable"
                : expired
                  ? "Time elapsed"
                  : activeFocus
                    ? "In progress"
                    : "Ready"}
          </span>
        </div>

        {focus.status === "loading" ? (
          <div className="md-focus-loading">
            Loading your session...
          </div>
        ) : focus.status === "error" ? (
          <div className="md-focus-error">
            <h3>Focus unavailable</h3>

            <p role="alert">
              {focus.message}
            </p>

            <button
              type="button"
              className="md-focus-button"
              onClick={refresh}
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            <h3>
              {expired
                ? "Ready to finish"
                : activeFocus
                  ? "Focus in progress"
                  : "Deep focus"}
            </h3>

            <p>
              {expired
                ? "Open Focus to save your completed session."
                : activeFocus
                  ? "Stay present. One moment at a time."
                  : "Give one task your full attention."}
            </p>

            <div
              className="focus-clock"
              role="timer"
              aria-label="Focus time remaining"
            >
              <svg viewBox="0 0 160 160" aria-hidden="true">
                {Array.from({ length: 12 }, (_, i) => (
                  <circle key={i} cx="80" cy="80" r="68" fill="none" strokeWidth="9"
                    strokeLinecap="round" strokeDasharray="23 410"
                    transform={`rotate(${i * 30 - 85} 80 80)`}
                    className={i < Math.ceil((100 - focusProgress) * .12) ? "lit" : ""} />
                ))}
              </svg>
              <AnimatedClock value={formatCountdown(remainingSeconds)} />
            </div>
            <div className="md-presets" role="group" aria-label="Focus duration">
              {[25, 45, 15].map(value => (
                <button key={value} type="button" disabled={starting || !!activeFocus}
                  aria-pressed={activeFocus ? sessionDuration(activeFocus) === value * 60 : minutes === value}
                  onClick={() => setMinutes(value)}>{value}m</button>
              ))}
              <span>Target: 2h</span>
            </div>
            {startError && !activeFocus && <p role="alert">Couldn’t start the timer. Try again.</p>}

            <button
              type="button"
              className="md-focus-button"
              disabled={starting}
              onClick={activeFocus ? onFocus : startTimer}
            >
              {expired
                ? "Finish session"
                : activeFocus
                  ? "Open Focus"
                  : starting ? "Starting…" : "Start focus timer"}

              <Icon
                name="arrow-right"
                size={15}
              />
            </button>
            <button type="button" className="md-totals" onClick={onFocus} aria-label="Open Focus history">
              {totals.status === "success"
                ? `Session ${totals.data.count + 1} · ${formatAggregateDuration(totals.data.seconds)} focused today`
                : "Open Focus"}
            </button>
          </>
        )}
      </section>

      {/* HABITS CARD */}

      <section
        className="aside-card md-habits-card"
        aria-label="Today's habit overview"
      >
        <div className="section-heading">
          <h3>
            <Icon name="flame" size={18} />
            Daily habits
          </h3>

          {habitData &&
            habitData.total > 0 && (
              <span
                className={
                  "badge" +
                  (
                    habitData.completed ===
                    habitData.total
                      ? " badge-success"
                      : ""
                  )
                }
              >
                {habitData.completed}/{habitData.total} · {habitData.percent}%
              </span>
            )}
        </div>

        {habits.status === "loading" ? (
          <p className="md-summary-message">
            Loading today's habits...
          </p>
        ) : habits.status === "error" ? (
          <>
            <p
              className="md-summary-error"
              role="alert"
            >
              {habits.message}
            </p>

            <button
              type="button"
              className="btn btn-secondary md-wide"
              onClick={refresh}
            >
              Try again
            </button>
          </>
        ) : habits.data.total === 0 ? (
          <>
            <p className="md-summary-message">
              No daily habits yet. Start with
              one small routine.
            </p>

            <button
              type="button"
              className="btn btn-secondary md-wide"
              onClick={onHabits}
            >
              Create a habit
              <Icon
                name="arrow-right"
                size={15}
              />
            </button>
          </>
        ) : (
          <>
            <div className="md-week-summary">
              <strong className="md-donut" style={{ background: `conic-gradient(var(--accent) ${habits.data.percent}%, var(--border) 0)` }}>
                <span>{habits.data.percent}%</span>
              </strong>
              <div>
                <strong>{habits.data.completed}/{habits.data.total}</strong>
                <div className="md-summary-caption">completed today</div>
                <div className="md-week">
                  {habits.data.week.map(({ day, active }, i) => (
                    <span key={day} className={active ? "checked" : ""}
                      aria-current={day === today ? "date" : undefined}
                      title={day + (active ? " · Checked in" : "")}>
                      {"MTWTFSS"[i]}
                    </span>
                  ))}
                </div>
                <div className="md-streak"><Icon name="flame" size={14}/>
                  {habits.data.streak ? `${habits.data.streak}-day streak` : "Start a streak"}
                </div>
              </div>
            </div>

            <div className="md-habit-list">
              {habits.data.previews.map(
                (habit) => (
                  <div
                    key={habit.id}
                    className={
                      "md-habit-row" +
                      (
                        habit.completed
                          ? " is-done"
                          : ""
                      )
                    }
                  >
                    <span
                      className="md-habit-check" role="img"
                      aria-label={
                        habit.completed
                          ? "Completed"
                          : "Not completed"
                      }
                    >
                      {habit.completed && (
                        <Icon
                          name="check"
                          size={12}
                        />
                      )}
                    </span>

                    <span className="md-habit-name">
                      {habit.name}
                    </span>
                  </div>
                )
              )}
            </div>

            {habits.data.total > 3 && (
              <div className="md-summary-caption">
                {habits.data.total - 3} more {habits.data.total === 4 ? "habit" : "habits"}…
              </div>
            )}

            {habits.data.completed ===
              habits.data.total && (
                <p className="md-all-done">
                  All daily habits completed.
                  Nice work!
                </p>
              )}

            <button
              type="button"
              className="btn btn-secondary md-wide"
              onClick={onHabits}
            >
              Open Habits

              <Icon
                name="arrow-right"
                size={15}
              />
            </button>
          </>
        )}
      </section>

      {/* MANUAL REFRESH */}

      <button
        type="button"
        className="text-link md-refresh"
        disabled={
          habits.status === "loading" ||
          focus.status === "loading"
        }
        onClick={refresh}
      >
        Refresh overview
      </button>

    </aside>
  );
}
