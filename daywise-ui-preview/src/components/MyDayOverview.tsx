import {
  useCallback,
  useEffect,
  useState,
} from "react";

import Icon from "./Icons";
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
};

type ActiveFocus = {
  id: string;
  target_minutes: number;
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
          .select("habit_id")
          .eq("checkin_date", today)
          .order("habit_id", {
            ascending: true,
          })
          .range(from, to)
      ),
    ]);

  const completedIds = new Set(
    checkins.map(
      (checkin) => checkin.habit_id
    )
  );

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
      "id,target_minutes,target_ends_at"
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

function formatCountdown(seconds: number) {
  const safe = Math.max(0, seconds);

  const minutes = Math.floor(safe / 60);
  const remainder = safe % 60;

  return (
    String(minutes).padStart(2, "0") +
    ":" +
    String(remainder).padStart(2, "0")
  );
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
    session.target_minutes * 60,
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

  const activeFocus =
    focus.status === "success"
      ? focus.data
      : null;

  const remainingSeconds = activeFocus
    ? getRemainingSeconds(
        activeFocus,
        now
      )
    : 25 * 60;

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
              (activeFocus.target_minutes * 60)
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
              {formatCountdown(
                remainingSeconds
              )}
            </div>

            {activeFocus && (
              <div
                className="md-focus-progress"
                role="progressbar"
                aria-label="Focus progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={
                  Math.round(focusProgress)
                }
              >
                <span
                  style={{
                    width: `${focusProgress}%`,
                  }}
                />
              </div>
            )}

            <button
              type="button"
              className="md-focus-button"
              onClick={onFocus}
            >
              {expired
                ? "Finish session"
                : activeFocus
                  ? "Open Focus"
                  : "Start focusing"}

              <Icon
                name="arrow-right"
                size={15}
              />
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
                {habitData.percent}%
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
            <div className="md-habit-count">
              {habits.data.completed}

              <span>
                {" / "}
                {habits.data.total}
              </span>
            </div>

            <div className="md-summary-caption">
              Completed today
            </div>

            <div
              className="progress-track md-habit-progress"
              role="progressbar"
              aria-label="Today's habit completion"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={
                habits.data.percent
              }
            >
              <div
                style={{
                  width:
                    `${habits.data.percent}%`,
                }}
              />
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
                      className="md-habit-check"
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
                Showing 3 of{" "}
                {habits.data.total} habits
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

      {/* EXISTING DASHBOARD QUOTE */}

      <div className="aside-quote">
        “Small daily disciplines create
        extraordinary long-term momentum.”
      </div>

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
