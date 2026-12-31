import Icon from './Icons'
import { useCompactPortrait } from '../usePhone'
import { SlidingGroup } from './TaskControls'

import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { sessionDuration, formatAggregateDuration } from "../lib/focusDuration";
import { neon } from "../lib/neon";
import { useResumeRefresh } from "../lib/workspaceSync";

type CompletedTask = {
  id: string;
  completed_at: string;
};

type Habit = {
  id: string;
  name: string;
  created_at: string;
};

type Checkin = {
  habit_id: string;
  checkin_date: string;
};

type FocusSession = {
  id: string;
  target_minutes: number;
  started_at: string;
  target_ends_at: string;
};

type InsightsData = {
  tasks: CompletedTask[];
  habits: Habit[];
  checkins: Checkin[];
  focus: FocusSession[];
};

type Period = 7 | 30;

type InsightsPageProps = {
  timezone?: string;
};

type DailyActivity = {
  date: string;
  tasks: number;
  focusSeconds: number;
  checkins: number;
};

type HabitPerformance = {
  recent: boolean[];
  id: string;
  name: string;
  completed: number;
  eligible: number;
  consistency: number | null;
  currentStreak: number;
  longestStreak: number;
};

const PAGE_SIZE = 200;

// ==========================================
// DATE UTILITIES
// ==========================================

function dateInZone(
  value: string | number,
  timezone: string
) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return (
    `${get("year")}-${get("month")}-${get("day")}`
  );
}

function addDays(date: string, days: number) {
  const [year, month, day] =
    date.split("-").map(Number);

  return new Date(
    Date.UTC(year, month - 1, day + days)
  ).toISOString().slice(0, 10);
}

function daysBetween(
  start: string,
  end: string
) {
  const first = Date.parse(`${start}T00:00:00Z`);
  const last = Date.parse(`${end}T00:00:00Z`);

  return Math.round(
    (last - first) / 86400000
  );
}

function shortDate(date: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(new Date(`${date}T12:00:00Z`));
}

function currentStreak(
  dates: Set<string>,
  today: string
) {
  let cursor = dates.has(today)
    ? today
    : addDays(today, -1);

  let total = 0;

  while (dates.has(cursor)) {
    total++;
    cursor = addDays(cursor, -1);
  }

  return total;
}

function longestStreak(dates: Set<string>) {
  const sorted = [...dates].sort();

  let longest = 0;
  let current = 0;
  let previous: string | null = null;

  for (const date of sorted) {
    current =
      previous &&
      daysBetween(previous, date) === 1
        ? current + 1
        : 1;

    longest = Math.max(longest, current);
    previous = date;
  }

  return longest;
}

// ==========================================
// PAGINATED DATABASE READS
// ==========================================

type PageResult = {
  data: unknown;
  error: {
    message: string;
  } | null;
};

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

async function loadInsights(
  today: string
): Promise<InsightsData> {
  // Read a slightly wider UTC range.
  // Exact local dates are filtered later.

  const lower =
    `${addDays(today, -30)}T00:00:00Z`;

  const upper =
    `${addDays(today, 2)}T00:00:00Z`;

  const [tasks, habits, checkins, focus] =
    await Promise.all([
      readPages<CompletedTask>((from, to) =>
        neon
          .from("tasks")
          .select("id,completed_at")
          .eq("status", "completed")
          .gte("completed_at", lower)
          .lt("completed_at", upper)
          .order("completed_at", {
            ascending: true,
          })
          .order("id", {
            ascending: true,
          })
          .range(from, to)
      ),

      readPages<Habit>((from, to) =>
        neon
          .from("habits")
          .select("id,name,created_at")
          .order("id", {
            ascending: true,
          })
          .range(from, to)
      ),

      readPages<Checkin>((from, to) =>
        neon
          .from("habit_checkins")
          .select("habit_id,checkin_date")
          .lte("checkin_date", today)
          .order("habit_id", {
            ascending: true,
          })
          .order("checkin_date", {
            ascending: true,
          })
          .range(from, to)
      ),

      readPages<FocusSession>((from, to) =>
        neon
          .from("focus_sessions")
          .select(
            "id,target_minutes,started_at,target_ends_at"
          )
          .eq("status", "completed")
          .gte("target_ends_at", lower)
          .lt("target_ends_at", upper)
          .order("target_ends_at", {
            ascending: true,
          })
          .order("id", {
            ascending: true,
          })
          .range(from, to)
      ),
    ]);

  return {
    tasks,
    habits,
    checkins,
    focus,
  };
}

// ==========================================
// ANALYTICS CALCULATIONS
// ==========================================

function calculateInsights(
  data: InsightsData,
  period: Period,
  today: string,
  timezone: string
) {
  const start = addDays(today, -(period - 1));

  const daily: DailyActivity[] =
    Array.from(
      { length: period },
      (_, index) => ({
        date: addDays(start, index),
        tasks: 0,
        focusSeconds: 0,
        checkins: 0,
      })
    );

  const dailyMap = new Map(
    daily.map((day) => [day.date, day])
  );

  // Count currently completed tasks.

  let completedTasks = 0;

  for (const task of data.tasks) {
    if (!task.completed_at) continue;

    const date = dateInZone(
      task.completed_at,
      timezone
    );

    const day = dailyMap.get(date);

    if (!day) continue;

    day.tasks++;
    completedTasks++;
  }

  // Focus time uses exact planned seconds.
  // Attribute each completed session to
  // the local date of its target ending time.

  let focusSeconds = 0;
  let completedSessions = 0;

  for (const session of data.focus) {
    const date = dateInZone(
      session.target_ends_at,
      timezone
    );

    const day = dailyMap.get(date);

    if (!day) continue;

    const seconds = sessionDuration(session);
    day.focusSeconds += seconds;
    focusSeconds += seconds;
    completedSessions++;
  }

  // Group check-in dates by habit.

  const datesByHabit =
    new Map<string, Set<string>>();

  for (const checkin of data.checkins) {
    if (checkin.checkin_date > today) {
      continue;
    }

    if (!datesByHabit.has(checkin.habit_id)) {
      datesByHabit.set(
        checkin.habit_id,
        new Set<string>()
      );
    }

    datesByHabit
      .get(checkin.habit_id)!
      .add(checkin.checkin_date);
  }

  let totalCheckins = 0;
  let totalEligible = 0;

  const habitPerformance:
    HabitPerformance[] = [];

  for (const habit of data.habits) {
    const created = dateInZone(
      habit.created_at,
      timezone
    );

    const eligibleStart =
      created > start
        ? created
        : start;

    const eligible = Math.max(
      0,
      daysBetween(eligibleStart, today) + 1
    );

    const dates =
      datesByHabit.get(habit.id) ??
      new Set<string>();

    let completed = 0;

    for (const date of dates) {
      if (
        date < eligibleStart ||
        date > today
      ) {
        continue;
      }

      const day = dailyMap.get(date);

      if (day) {
        day.checkins++;
        completed++;
      }
    }

    totalCheckins += completed;
    totalEligible += eligible;

    habitPerformance.push({
      recent: Array.from({length:14}, (_, i) => dates.has(addDays(today, i - 13))),
      id: habit.id,
      name: habit.name,
      completed,
      eligible,

      consistency:
        eligible > 0
          ? Math.round(
              completed / eligible * 100
            )
          : null,

      currentStreak:
        currentStreak(dates, today),

      longestStreak:
        longestStreak(dates),
    });
  }

  habitPerformance.sort(
    (a, b) =>
      (b.consistency ?? -1) -
        (a.consistency ?? -1) ||
      a.name.localeCompare(b.name)
  );

  const bestHabit =
    [...habitPerformance].sort(
      (a, b) =>
        b.longestStreak -
        a.longestStreak
    )[0];

  return {
    start,
    today,
    daily,
    completedTasks,
    completedSessions,
    focusSeconds,
    totalCheckins,
    totalEligible,

    habitConsistency:
      totalEligible > 0
        ? Math.round(
            totalCheckins /
            totalEligible * 100
          )
        : null,

    bestStreak:
      bestHabit?.longestStreak ?? 0,

    bestHabitName:
      bestHabit &&
      bestHabit.longestStreak > 0
        ? bestHabit.name
        : null,

    habitPerformance,
  };
}

// ==========================================
// SIMPLE CHART COMPONENT
// ==========================================

function ActivityChart({
  title,
  description,
  days,
  metric,
  unit,
}: {
  title: string;
  description: string;
  days: DailyActivity[];
  metric: "tasks" | "focusSeconds";
  unit: string;
}) {
  const max = Math.max(
    1,
    ...days.map((day) => day[metric])
  );

  const peak = days.find(day => day[metric] === max);
  const weeklyTicks = days.length > 7;
  const formatUnit = (value: number) => metric === "focusSeconds"
    ? formatAggregateDuration(value)
    : `${value} ${value === 1 ? "task" : unit}`;

  const total = days.reduce(
    (sum, day) => sum + day[metric],
    0
  );

  const activeDays = days.filter(day => day.focusSeconds > 0);
  const focusColors = ['#579c93', '#d99754', '#8878c3', 'var(--dw-primary)'];
  const dayColor = (index: number) => focusColors[index % focusColors.length];
  const plot = useRef<SVGSVGElement>(null);
  const [{width, height}, setPlotSize] = useState({width: 300, height: 176});
  const hasPlot = metric === "tasks" && total > 0;
  useEffect(() => {
    if (!hasPlot || !plot.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const {width, height} = entry.contentRect;
      if (width && height) setPlotSize({width, height});
    });
    observer.observe(plot.current);
    return () => observer.disconnect();
  }, [hasPlot]);
  // Center each point over its daily value. The month view has multiple rows of values.
  const x = (i: number) => weeklyTicks
    ? 14 + i * (width - 28) / (days.length - 1)
    : width * (i + 0.5) / days.length;
  const baseline = height - 26;
  const y = (value: number) => baseline - value * (baseline - 8) / max;
  const curve = days.map((day, i) => {
    if (!i) return `M${x(i)} ${y(day[metric])}`;
    const mid = (x(i - 1) + x(i)) / 2;
    return `C${mid} ${y(days[i - 1][metric])} ${mid} ${y(day[metric])} ${x(i)} ${y(day[metric])}`;
  }).join(" ");

  return (
    <section className="di-card">
      <h2 className="di-section-title">
        {title}
      </h2>

      <p className="di-muted">
        {description}
      </p>

      {total === 0 ? (
        <div className="di-empty">
          No recorded activity in this period.
        </div>
      ) : (
        <>
          {metric === "tasks" ? (
            <svg ref={plot} className="velocity" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title}: ${formatUnit(total)}`}>
              <defs><linearGradient id="velocity-fill" x2="0" y2="1">
                <stop stopColor="currentColor" stopOpacity=".24"/>
                <stop offset="1" stopColor="currentColor" stopOpacity="0"/>
              </linearGradient></defs>
              {[8, (baseline + 8) / 2, baseline].map(y => <line key={y} x1={x(0)} x2={x(days.length-1)} y1={y} y2={y} stroke="var(--dw-divider)" strokeDasharray="3 4"/>)}
              <path d={`${curve} V${baseline} H${x(0)} Z`} fill="url(#velocity-fill)"/>
              <path d={curve} fill="none" stroke="currentColor" strokeWidth="2"/>
              {days.map((day,i) => <g key={day.date}>
                <circle cx={x(i)} cy={y(day.tasks)} r={day === peak ? 5 : weeklyTicks ? 2 : 3} strokeWidth="2" stroke="currentColor" fill={day === peak ? "var(--dw-accent)" : "var(--dw-surface)"}>
                  <title>{shortDate(day.date)} · {formatUnit(day.tasks)}</title>
                </circle>
                {(!weeklyTicks || i % 7 === 2) && <text x={x(i)} y={height - 5} textAnchor="middle" fontSize="12" fill="var(--dw-text-muted)">{Number(day.date.slice(-2))}</text>}
              </g>)}
            </svg>
          ) : <div className="focus-balance">
            <svg viewBox="0 0 100 100" role="img" aria-label={`Total focus time ${formatUnit(total)}`}>
              {activeDays.map((day,i) => <circle key={day.date} cx="50" cy="50" r="40"
                fill="none" stroke={dayColor(i)}
                strokeWidth="12" pathLength="100" transform="rotate(-90 50 50)"
                strokeDasharray={`${100 * day.focusSeconds / total} 100`}
                strokeDashoffset={-100 * activeDays.slice(0,i).reduce((n,d) => n + d.focusSeconds,0) / total}>
                <title>{shortDate(day.date)} · {formatUnit(day.focusSeconds)}</title>
              </circle>)}
            </svg>
            <ul className="focus-days" aria-label="Focus time by active day">
              {activeDays.map((day, i) => (
                <li key={day.date}>
                  <span aria-hidden="true" style={{ backgroundColor: dayColor(i) }} />
                  <time dateTime={day.date}>{shortDate(day.date)}</time>
                  <strong>{formatUnit(day.focusSeconds)}</strong>
                </li>
              ))}
            </ul>
          </div>}

          {metric === "focusSeconds" ? (
            <div className="focus-summary">
              <div><strong>{formatUnit(total)}</strong>Total focus</div>
              <div><strong>{activeDays.length}</strong>Active days</div>
              <div><strong>{formatUnit(max)}</strong>Peak &middot; {peak && shortDate(peak.date)}</div>
            </div>
          ) : <div className="di-muted">
            Highest day: {peak && shortDate(peak.date)} · {formatUnit(max)}
          </div>}

        </>
      )}
      <ol className="di-days" aria-label={title + " daily values"}>
        {days.map(day => (
          <li key={day.date}>
            <time dateTime={day.date} aria-label={shortDate(day.date)}>{Number(day.date.slice(-2))}</time>
            <strong>{metric === "tasks" ? day.tasks : formatUnit(day.focusSeconds)}</strong>
          </li>
        ))}
      </ol>
    </section>
  );
}

// STYLES
// ==========================================

const css = `
.dw-insights {
  max-width: 1200px;
  margin: 0 auto;
  padding: 32px 24px 90px;
  color: var(--dw-text);
}

.dw-insights * {
  box-sizing: border-box;
}

.dw-insights button {
  cursor: pointer;
  font: inherit;
}

.dw-insights button:disabled {
  opacity: .55;
  cursor: not-allowed;
}

.di-header,
.di-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.di-header {
  margin-bottom: 24px;
}

.di-header h1 {
  font-size: 30px;
  margin: 6px 0;
}

.di-eyebrow {
  color: var(--dw-primary);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: .14em;
}

.di-muted {
  color: var(--dw-text-muted);
  font-size: 13px;
  line-height: 1.6;
  margin: 4px 0;
}

.di-periods {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.di-button {
  background: var(--dw-white-surface);
  color: var(--dw-insights-text);
  border: 1px solid var(--dw-border);
  border-radius: 9px;
  padding: 10px 14px;
  min-height: 44px;
}

.di-button.selected {
  background: var(--dw-primary);
  color: var(--dw-insights-text-2);
  border-color: var(--dw-primary);
}

.di-toolbar {
  margin-bottom: 20px;
  flex-wrap: wrap;
}

.di-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 15px;
  margin-bottom: 20px;
}

.di-card {
  background: var(--dw-white-surface);
  border: 1px solid var(--dw-border);
  border-radius: 14px;
  padding: 20px;
  min-width: 0;
}

.di-metric {
  min-height: 140px;
}

.di-metric-icon {
  color: var(--dw-primary);
  background: var(--dw-primary-soft);
  border-radius: 10px;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  font-size: 18px;
  margin-bottom: 12px;
}

.di-value {
  font-weight: 750;
  font-size: clamp(22px, 3vw, 30px);
  margin: 5px 0;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.di-section-title {
  font-size: 16px;
  font-weight: 700;
  margin: 0 0 6px;
}

.di-charts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 20px;
}

.di-empty {
  padding: 42px 12px;
  text-align: center;
  color: var(--dw-text-muted);
  font-size: 13px;
  line-height: 1.7;
}

.di-habit {
  padding: 16px 0;
  border-bottom: 1px solid var(--dw-divider);
}

.di-habit:last-child {
  border-bottom: 0;
}

.di-habit-name {
  font-size: 14px;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.di-details {
  margin-top: 16px;
}

.di-details summary {
  cursor: pointer;
  color: var(--dw-primary);
  font-size: 13px;
}

.di-error {
  background: var(--dw-insights-bg-2);
  color: var(--dw-insights-text-3);
  border-radius: 10px;
  padding: 16px;
  overflow-wrap: anywhere;
}

.di-footnote {
  margin: 18px 0;
  color: var(--dw-text-muted);
  font-size: 12px;
  line-height: 1.7;
}

 .di-details summary { min-height:44px; padding:12px 0; }
/* Reserve equal tick space for every bar, including unlabeled days. */
.di-metric { min-height:0; }
@media (max-width: 950px) {
  .di-metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .dw-insights {
    padding: 20px 14px 100px;
  }

  .di-header h1 {
    font-size: 25px;
  }

  .di-charts {
    grid-template-columns: 1fr;
  }

  .di-card {
    padding: 15px;
  }

  .di-metrics {
    gap: 12px;
  }

  .di-chart {
    gap: 2px;
  }

  .di-chart-label {
    font-size: 12px;
  }
}
@media (max-width: 400px) { .di-metrics { grid-template-columns:minmax(0,1fr); } .di-header { align-items:flex-start; } }
`;

// ==========================================
// MAIN PAGE
// ==========================================

export default function InsightsPage({
  timezone = "UTC",
}: InsightsPageProps) {
  const [period, setPeriod] =
    useState<Period>(7);

  const [clock, setClock] =
    useState(() => Date.now());

  const [refreshKey, setRefreshKey] =
    useState(0);

  const [data, setData] =
    useState<InsightsData | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const today = dateInZone(clock, timezone);

  // Update the local reporting date without
  // sending a database request every minute.

  useEffect(() => {
    function updateClock() {
      setClock(Date.now());
    }

    const timer = window.setInterval(
      updateClock,
      60000
    );

    window.addEventListener(
      "focus",
      updateClock
    );

    return () => {
      window.clearInterval(timer);

      window.removeEventListener(
        "focus",
        updateClock
      );
    };
  }, []);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError("");
    setData(null);

    void loadInsights(today)
      .then((result) => {
        if (active) {
          setData(result);
        }
      })
      .catch((reason: unknown) => {
        if (!active) return;

        setError(
          reason instanceof Error
            ? reason.message
            : "Unable to load insights."
        );
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [today, timezone, refreshKey]);

  const stats = useMemo(() => {
    if (!data) return null;

    return calculateInsights(
      data,
      period,
      today,
      timezone
    );
  }, [data, period, today, timezone]);

  function refresh() {
    setClock(Date.now());
    setRefreshKey((value) => value + 1);
  }

  useResumeRefresh(() => {
    if (!loading) {
      refresh();
    }
  });

  const portrait = useCompactPortrait()
  const viewControls = (
        <SlidingGroup className="di-periods" label="Reporting period">
          {([7, 30] as const).map((days) => (
            <button
              key={days}
              type="button"
              className={
                "di-button" +
                (
                  period === days
                    ? " selected"
                    : ""
                )
              }
              aria-pressed={period === days}
              onClick={() => setPeriod(days)}
            >
              <span className="period-long">Last {days} days</span><span className="period-short">{days}d</span>
            </button>
          ))}
        </SlidingGroup>
  )

  return (
    <section className="dw-insights">
      <style>{css}</style>

      <header className="di-header">
        <h1>Insights</h1>

        <button aria-label="Refresh insights" title="Refresh insights"
          type="button"
          className="di-button"
          disabled={loading}
          onClick={refresh}
        >
          {portrait ? <Icon name="refresh" size={16} /> : "Refresh insights"}
        </button>
        {portrait && viewControls}
      </header>

      <div className="di-row di-toolbar">
        <div>
          <div className="di-muted">
            {shortDate(
              addDays(today, -(period - 1))
            )}
            {" – "}
            {shortDate(today)}
            {" · "}
            {timezone}
          </div>
        </div>

        {!portrait && viewControls}
      </div>

      {loading && (
        <div className="di-card di-empty">
          Loading your private activity...
        </div>
      )}

      {!loading && error && (
        <div
          className="di-error"
          role="alert"
        >
          {error}

          <p>
            Use Refresh to try again.
          </p>
        </div>
      )}

      {!loading && !error && stats && (
        <>
          <p className="insight-summary">
            {stats.completedTasks > 0 && <>Busiest day: {shortDate(stats.daily.reduce((best, day) => day.tasks > best.tasks ? day : best).date)} · </>}
            {stats.completedTasks} {stats.completedTasks === 1 ? "task" : "tasks"} completed this period · {formatAggregateDuration(stats.focusSeconds)} focused
          </p>
          <div className="di-metrics">
            <article className="di-card di-metric">
              <div className="di-metric-icon">
                ✓
              </div>

              <div className="di-muted">
                Tasks done
              </div>

              <div className="di-value">
                {stats.completedTasks}
              </div>

              <div className="di-muted">
                In the selected period
              </div>
            </article>

            <article className="di-card di-metric">
              <div className="di-metric-icon">
                ◷
              </div>

              <div className="di-muted">
                Focus time
              </div>

              <div className="di-value">
                {formatAggregateDuration(
                  stats.focusSeconds
                )}
              </div>

              <div className="di-muted">
                {stats.completedSessions}
                {stats.completedSessions === 1 ? " completed session" : " completed sessions"}
              </div>
            </article>

            <article className="di-card di-metric">
              <div className="di-metric-icon">
                ↗
              </div>

              <div className="di-muted">
                Consistency
              </div>

              <div className="di-value">
                {stats.habitConsistency === null
                  ? "—"
                  : `${stats.habitConsistency}%`}
              </div>

              <div className="di-muted">
                {stats.totalCheckins}
                {" / "}
                {stats.totalEligible}
                {stats.totalEligible === 1 ? " habit-day" : " habit-days"}
              </div>
            </article>

            <article className="di-card di-metric">
              <div className="di-metric-icon">
                ☆
              </div>

              <div className="di-muted">
                Best streak
              </div>

              <div className="di-value">
                {stats.bestStreak}
                {" "}
                {stats.bestStreak === 1
                  ? "day"
                  : "days"}
              </div>

              <div className="di-muted">
                {stats.bestHabitName ??
                  "No streak yet"}
                <span className="di-all-time">All time</span>
              </div>
            </article>
          </div>

          <div className="di-charts">
            <ActivityChart
              title="Task velocity"
              description={
                "Completed tasks by local date."
              }
              days={stats.daily}
              metric="tasks"
              unit="tasks"
            />

            <ActivityChart
              title="Focus balance by day"
              description={
                "Planned duration of completed sessions."
              }
              days={stats.daily}
              metric="focusSeconds"
              unit="duration"
            />
          </div>

          <section className="di-card">
            <h2 className="di-section-title">
              Habit performance
            </h2>

            <p className="di-muted">
              {stats.totalCheckins} / {stats.totalEligible} check-ins
            </p>

            {stats.habitPerformance.length === 0 ? (
              <div className="di-empty">
                No habits yet. Create a daily
                habit to start tracking consistency.
              </div>
            ) : (
              <>
                <div className="rhythm-label">Last 14 days <span>Less <i /><i /><i /> More</span></div>
                <div className="rhythm">
                  {Array.from({length:14}, (_, i) => {
                    const count = stats.habitPerformance.filter(h => h.recent[i]).length;
                    const label = `${shortDate(addDays(stats.today,i-13))}: ${count} check-ins`;
                    return <span key={i} role="img" aria-label={label} title={label}
                      style={{background:count ? `color-mix(in srgb,var(--dw-primary) ${100 * count / stats.habitPerformance.length}%,var(--dw-primary-soft))` : 'var(--dw-surface-sunken)'}}/>;
                  })}
                </div>
                {stats.habitPerformance.map(habit => (
                  <article className="di-habit rhythm-row" key={habit.id}>
                    <div className="habit-gauge">
                      <svg viewBox="0 0 92 92" aria-hidden="true"><circle cx="46" cy="46" r="40"/><circle cx="46" cy="46" r="40" pathLength="100" strokeDasharray={`${habit.consistency ?? 0} 100`}/></svg>
                      {habit.consistency === null ? "—" : `${habit.consistency}%`}
                    </div>
                    <div><strong>{habit.name}</strong>
                      <div className="di-muted">{habit.completed} / {habit.eligible} {habit.eligible === 1 ? "day" : "days"} · Best streak {habit.longestStreak}d</div>
                    </div>
                    <div className="rhythm-week">
                      {habit.recent.slice(-7).map((done,i) => {
                        const date = addDays(stats.today,i-6);
                        return <span key={date} role="img" aria-label={`${shortDate(date)}: ${done ? 'checked in' : 'no check-in'}`}>
                          {Number(date.slice(-2))}<b data-done={done}>{done ? '✓' : ''}</b>
                        </span>
                      })}
                    </div>
                  </article>
                ))}
              </>
            )}
          </section>

          <details className="di-details di-footnote">
            <summary>How these insights are calculated</summary>
            <p>Days follow your saved timezone. Reopened or deleted tasks, deleted habits and their history, and canceled focus sessions are excluded.</p>
            <p>Best streaks use all available history. Focus time uses planned durations of completed sessions and does not measure attention.</p>
          </details>
        </>
      )}
    </section>
  );
}
