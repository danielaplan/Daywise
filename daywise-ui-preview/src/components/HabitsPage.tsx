
import Icon from './Icons'
import Modal from './Modal'
import { useActionDialog } from './ActionDialog'

import { useEffect, useMemo, useState } from "react";
import { neon } from "../lib/neon";
import {
  useLeaveGuard,
  useResumeRefresh,
} from "../lib/workspaceSync";

type Habit = {
  id: string;
  name: string;
  description: string;
  version: number;
  created_at: string;
};

type Checkin = {
  habit_id: string;
  checkin_date: string;
};

type Editor = {
  id: string | null;
  version: number;
  name: string;
  description: string;
  originalName: string;
  originalDescription: string;
};

const historyDate = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeZone: "UTC" });
const historyWeekday = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });

function localDate(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${value("year")}-${value("month")}-${value("day")}`;
}

function addDays(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(
    Date.UTC(year, month - 1, day + days)
  ).toISOString().slice(0, 10);
}

function getStreak(dates: Set<string>, today: string) {
  let date = dates.has(today) ? today : addDays(today, -1);
  let count = 0;

  while (dates.has(date) && count < 10000) {
    count++;
    date = addDays(date, -1);
  }

  return count;
}

const css = `
.dw-habits{max-width:1180px;margin:auto;padding:32px 25px 70px;color:var(--dw-text)}
.dw-habits *{box-sizing:border-box}
.dw-habits button{cursor:pointer;font:inherit}
.dw-habits button:disabled{opacity:.55;cursor:not-allowed}
.dh-header,.dh-row{display:flex;align-items:center;justify-content:space-between;gap:14px}
.dh-header{margin-bottom:25px}
.dh-eyebrow{font-size:11px;font-weight:800;letter-spacing:.14em;color:var(--dw-primary)}
.dw-habits h1{font-size:30px;margin:7px 0}
.dh-muted{color:var(--dw-text-muted);font-size:13px}
.dh-primary{background:var(--dw-primary);color:var(--dw-habits-text);border:0;border-radius:9px;padding:11px 16px;font-weight:700}
.dh-secondary{background:var(--dw-white-surface);border:1px solid var(--dw-border);border-radius:9px;padding:10px 13px;color:var(--dw-text)}
.dh-danger{background:var(--dw-habits-bg);color:var(--dw-habits-text-2);border:1px solid var(--dw-habits-border);border-radius:9px;padding:10px 13px}
.dh-summary,.dh-card{background:var(--dw-white-surface);border:1px solid var(--dw-habits-border-2);border-radius:14px;padding:20px}
.dh-summary{margin-bottom:18px}
.dh-meter{height:9px;background:var(--dw-progress-track);border-radius:12px;overflow:hidden;width:220px;max-width:35vw}
.dh-meter span{display:block;height:100%;background:var(--dw-primary)}
.dh-toolbar{margin:20px 0 14px;flex-wrap:wrap}
.dh-toolbar-controls{width:100%;display:flex;gap:8px;min-width:0;max-width:100%}
.dh-toolbar-controls .dh-input{flex:1;min-width:0}
.dh-toolbar-controls .dh-secondary{flex-shrink:0}
.dh-input{font:inherit;padding:11px;border:1px solid var(--dw-border);border-radius:9px;color:var(--dw-text);background:var(--dw-white-surface)}
.dh-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.dh-card h2{font-size:17px;margin:0 0 6px;overflow-wrap:anywhere}
.dh-description{color:var(--dw-text-muted);font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}
.dh-week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;margin:16px 0}
.dh-day{text-align:center;font-size:11px;color:var(--dw-text-muted)}
.dh-day{overflow-wrap:anywhere}
.dh-date{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:44px;padding:4px 0;border-radius:8px;background:var(--dw-surface-soft);margin-top:5px}
.dh-date.today{outline:2px solid var(--dw-focus-ring);outline-offset:2px}
.dh-date.checked{color:var(--dw-habits-text);background:var(--dw-primary)}
.dh-pill{display:inline-flex;align-items:center;gap:4px;background:var(--dw-primary-soft);color:var(--dw-primary);padding:5px 9px;border-radius:20px;font-size:12px;font-weight:700}
.dh-check{min-height:44px;background:var(--dw-primary-soft);color:var(--dw-primary);border:1px solid var(--dw-border);padding:10px;border-radius:9px;font-weight:700}
.dh-check.checked{background:var(--dw-habits-bg-2);color:var(--dw-habits-text-3);border-color:var(--dw-habits-border-3)}
.dh-message{margin:12px 0;padding:12px;background:var(--dw-success-bg);color:var(--dw-success);border-radius:9px;font-size:13px}
.dh-message.error{background:var(--dw-habits-bg-3);color:var(--dw-habits-text-4)}
.dh-empty{text-align:center;padding:60px 20px;background:var(--dw-white-surface);border:1px dashed var(--dw-border);border-radius:14px;color:var(--dw-text-muted)}
.dh-overlay{position:fixed;inset:0;z-index:100;background:var(--dw-habits-bg-4);display:flex;align-items:center;justify-content:center;padding:16px}
.dh-dialog{width:min(520px,100%);max-height:92vh;overflow-y:auto;background:var(--dw-white-surface);border-radius:16px;padding:24px}
.dh-dialog h2{margin:0 0 14px}
.dh-dialog label{display:block;font-weight:700;font-size:13px;margin:14px 0 7px}
.dh-dialog input,.dh-dialog textarea{width:100%;font:inherit;border:1px solid var(--dw-border);border-radius:9px;padding:12px;color:var(--dw-text);background:var(--dw-white-surface)}
.dh-dialog textarea{min-height:115px;resize:vertical}
.dh-actions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;margin-top:18px}
@media(max-width:720px){
  .dw-habits{padding:20px 14px 90px}
  .dw-habits h1{font-size:25px}
  .dh-grid{grid-template-columns:1fr}
  .dh-toolbar{flex-direction:column;align-items:stretch}
  .dh-toolbar-controls{width:100%}
  .dh-summary{padding:16px}
  .dh-overlay{padding:0;align-items:stretch}
  .dh-dialog{width:100%;height:100%;max-height:100vh;border-radius:0}
}
`;

export default function HabitsPage() {
  const { confirm } = useActionDialog();
  const [habits, setHabits] = useState<Habit[]>([]);
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [canCheckIn, setCanCheckIn] = useState(false);
  const [timezone, setTimezone] = useState("UTC");
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState(false);
  const [recoveryRequired, setRecoveryRequired] =
    useState(false);

  const editorDirty = editor !== null && (
    editor.name !== editor.originalName ||
    editor.description !== editor.originalDescription
  );

  useLeaveGuard(
    "habit draft",
    editorDirty,
    busy
  );

  const today = localDate(timezone);
  const week = Array.from(
    { length: 7 },
    (_, index) => addDays(today, index - 6)
  );

  const datesByHabit = useMemo(() => {
    const result = new Map<string, Set<string>>();

    for (const checkin of checkins) {
      if (!result.has(checkin.habit_id)) {
        result.set(checkin.habit_id, new Set());
      }

      result.get(checkin.habit_id)!.add(checkin.checkin_date);
    }

    return result;
  }, [checkins]);

  const completedToday = habits.filter(
    (habit) => datesByHabit.get(habit.id)?.has(today)
  ).length;

  const visibleHabits = habits.filter((habit) =>
    `${habit.name} ${habit.description}`
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  );

  async function loadData(): Promise<Habit[]> {
    const [habitResult, checkinResult, settingsResult] =
      await Promise.all([
        neon.from("habits")
          .select("id,name,description,version,created_at")
          .order("created_at", { ascending: false }),

        neon.from("habit_checkins")
          .select("habit_id,checkin_date"),

        neon.from("user_settings")
          .select("timezone")
          .maybeSingle(),
      ]);

    if (habitResult.error) {
      throw new Error(habitResult.error.message);
    }
    if (checkinResult.error) {
      throw new Error(checkinResult.error.message);
    }
    if (settingsResult.error) {
      throw new Error(settingsResult.error.message);
    }
    setCanCheckIn(Boolean(settingsResult.data?.timezone));

    const loaded = (habitResult.data ?? []) as Habit[];

    setHabits(loaded);
    setCheckins((checkinResult.data ?? []) as Checkin[]);
    setTimezone(settingsResult.data?.timezone ?? "UTC");

    return loaded;
  }

  useEffect(() => {
    void loadData()
      .catch((error: unknown) => {
        setErrorMessage(true);
        setMessage(
          error instanceof Error ? error.message : "Load failed"
        );
      })
      .finally(() => setLoading(false));
  }, []);

  async function refresh(
    discardEditor = false
  ) {
    if (busy || loading) return;

    if (editor && !discardEditor) {
      return;
    }

    if (
      discardEditor &&
      !await confirmDiscard()
    ) {
      return;
    }

    setBusy(true);

    try {
      await loadData();
      setRecoveryRequired(false);

      if (discardEditor) {
        setEditor(null);
      }

      setErrorMessage(false);
      setMessage("Latest habits loaded.");

    } catch (error) {
      setErrorMessage(true);
      setMessage(
        error instanceof Error ? error.message : "Refresh failed"
      );

    } finally {
      setBusy(false);
    }
  }

  useResumeRefresh(() => {
    if (!editor && !recoveryRequired) {
      void refresh();
    }
  });

  function confirmDiscard() {
    if (!editor) return true;

    const dirty =
      editor.name !== editor.originalName ||
      editor.description !== editor.originalDescription;

    return !dirty || confirm({
      title: "Discard habit changes?", message: "Your unsaved edits to this habit will be lost.",
      icon: "alert", cancel: "Keep editing", action: "Discard changes", destructive: true,
    });
  }

  async function createNew() {
    if (busy || loading || recoveryRequired) return;
    if (!await confirmDiscard()) return;

    setEditor({
      id: null,
      version: 0,
      name: "",
      description: "",
      originalName: "",
      originalDescription: "",
    });
    setMessage("");
  }

  async function editHabit(habit: Habit) {
    if (busy || loading || recoveryRequired) return;
    if (!await confirmDiscard()) return;

    setEditor({
      id: habit.id,
      version: habit.version,
      name: habit.name,
      description: habit.description,
      originalName: habit.name,
      originalDescription: habit.description,
    });
    setMessage("");
  }

  async function closeEditor() {
    if (await confirmDiscard()) setEditor(null);
  }

  async function saveHabit() {
    if (
      !editor ||
      busy ||
      loading ||
      recoveryRequired
    ) return;

    const name = editor.name.trim();

    if (
      !name ||
      name.length > 100 ||
      editor.description.length > 500
    ) {
      setErrorMessage(true);
      setMessage(
        "Name must be 1–100 characters; " +
        "description at most 500."
      );
      return;
    }

    setBusy(true);
    setMessage("");

    let mutationAccepted = false;

    try {
      if (editor.id) {
        const { data, error } = await neon.rpc("update_habit", {
          p_habit_id: editor.id,
          p_expected_version: editor.version,
          p_name: name,
          p_description: editor.description,
        });

        if (error) throw new Error(error.message);

        mutationAccepted = true;

        if (Number(data) !== editor.version + 1) {
          throw new Error("Unexpected saved version.");
        }
      } else {
        const { data, error } = await neon.rpc("create_habit", {
          p_name: name,
          p_description: editor.description,
        });

        if (error) throw new Error(error.message);

        mutationAccepted = true;

        if (typeof data !== "string") {
          throw new Error("Unexpected habit ID.");
        }
      }

      setEditor(null);

      await loadData();

      setRecoveryRequired(false);
      setErrorMessage(false);
      setMessage("Habit saved successfully.");

    } catch (error) {
      setRecoveryRequired(true);
      setErrorMessage(true);

      setMessage(
        (
          mutationAccepted
            ? "The save was accepted, but reloading failed. "
            : "Unable to confirm the save. "
        ) +
        "Refresh your saved habits before retrying. " +
        (
          error instanceof Error
            ? error.message
            : "Save failed"
        )
      );

    } finally {
      setBusy(false);
    }
  }

  async function toggleToday(habit: Habit) {
    if (!canCheckIn) return;
    if (
      busy ||
      loading ||
      recoveryRequired ||
      editor
    ) return;

    const alreadyDone =
      datesByHabit.get(habit.id)?.has(today) ?? false;

    setBusy(true);
    setMessage("");

    try {
      const { data, error } = await neon.rpc(
        "set_habit_today",
        {
          p_habit_id: habit.id,
          p_expected_version: habit.version,
          p_completed: !alreadyDone,
        }
      );

      if (error) throw new Error(error.message);

      if (Number(data) !== habit.version + 1) {
        throw new Error("Unexpected saved version.");
      }

      await loadData();
      setErrorMessage(false);
      setMessage(
        alreadyDone
          ? "Today's check-in removed."
          : "Habit completed for today!"
      );
    } catch (error) {
      setRecoveryRequired(true);
      setErrorMessage(true);
      setMessage(
        (error instanceof Error ? error.message : "Check-in failed") +
        " Refresh if the habit changed elsewhere."
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteHabit() {
    if (
      !editor?.id ||
      busy ||
      loading ||
      recoveryRequired
    ) return;

    if (!await confirm({
      title: "Delete habit?",
      message: `“${editor.originalName}” and all its check-ins will be permanently deleted.`,
      icon: "trash", action: "Delete habit", destructive: true,
    })) return;

    setBusy(true);
    setMessage("");

    try {
      const { data, error } = await neon.rpc("delete_habit", {
        p_habit_id: editor.id,
        p_expected_version: editor.version,
      });

      if (error) throw new Error(error.message);
      if (data !== editor.id) {
        throw new Error("Unexpected deleted habit ID.");
      }

      await loadData();
      setEditor(null);
      setErrorMessage(false);
      setMessage("Habit and history deleted.");
    } catch (error) {
      setRecoveryRequired(true);
      setErrorMessage(true);
      setMessage(
        error instanceof Error ? error.message : "Delete failed"
      );
    } finally {
      setBusy(false);
    }
  }

  async function reloadEditor() {
    if (!editor?.id) return;

    if (!await confirm({
      title: "Reload habit?", message: "The latest saved version will replace your current edits.",
      icon: "refresh", cancel: "Keep editing", action: "Discard and reload", destructive: true,
    })) return;

    setBusy(true);

    try {
      const latest = await loadData();
      setRecoveryRequired(false);
      const found = latest.find((habit) => habit.id === editor.id);

      if (!found) {
        setEditor(null);
        setMessage("This habit is no longer available.");
      } else {
        setEditor({
          id: found.id,
          version: found.version,
          name: found.name,
          description: found.description,
          originalName: found.name,
          originalDescription: found.description,
        });
        setMessage("Latest version loaded.");
      }

      setErrorMessage(false);
    } catch (error) {
      setErrorMessage(true);
      setMessage(
        error instanceof Error ? error.message : "Reload failed"
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="dw-habits">
      <style>{css}</style>

      <header className="habit-overview">
        <div className="habit-gauge" aria-hidden="true">
          <svg viewBox="0 0 92 92">
            <circle cx="46" cy="46" r="40"/>
            <circle cx="46" cy="46" r="40" opacity={completedToday ? 1 : 0} pathLength="100"
              strokeDasharray={`${100 * completedToday / Math.max(habits.length,1)} 100`}/>
          </svg>
          <span>{Math.round(100 * completedToday / Math.max(habits.length,1))}%<small>Today</small></span>
        </div>
        <div className="habit-title">
          <small>
            {new Date(today + 'T12:00:00Z').toLocaleDateString('en-US', {weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})}
            <span className="habit-timezone">{timezone}</span>
          </small>
          <h1>Habits</h1>
          <strong>{completedToday} of {habits.length} done today</strong>
        </div>
      <div className="dh-row dh-toolbar">
        <div className="dh-toolbar-controls">
          <input
            className="dh-input"
            aria-label="Search habits"
            placeholder="Search habits..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button
            className="dh-secondary"
            disabled={busy || loading}
            onClick={() => void refresh()}
          >
            Refresh
          </button>
        </div>
      </div>

        <button
          className="dh-primary"
          disabled={busy || loading || recoveryRequired}
          onClick={createNew}
        >
          <Icon name="plus" size={16} /> New habit
        </button>
      </header>

      {!loading && !canCheckIn && (
        <p role="status">Set your timezone in Settings to enable daily check-ins.</p>
      )}
      {message && (
        <div
          className={
            "dh-message" + (errorMessage ? " error" : "")
          }
          role="status"
        >
          {message}
        </div>
      )}

      {loading ? (
        <div className="dh-empty">Loading habits...</div>
      ) : visibleHabits.length === 0 ? (
        <div className="dh-empty">
          {search
            ? <><p>No matching habits.</p><button className="btn btn-secondary" onClick={() => setSearch("")}>Clear search</button></>
            : "No habits yet. Create your first daily habit."}
        </div>
      ) : (
        <div className="dh-grid">
          {visibleHabits.map((habit) => {
            const dates =
              datesByHabit.get(habit.id) ?? new Set<string>();

            const done = dates.has(today);
            const streak = getStreak(dates, today);

            return (
              <article className="dh-card" key={habit.id}>
                <div className="dh-row">
                  <div>
                    <h2>{habit.name}<span className="dh-phone-streak" aria-label={`${streak} day streak`}><Icon name="flame" size={12} />{streak}d</span></h2>
                    {habit.description && <div className="dh-description">{habit.description}</div>}
                  </div>

                  <button
                    className="icon-button"
                    title="Edit habit"
                    disabled={busy || loading || recoveryRequired}
                    aria-label={`Edit ${habit.name}`}
                    onClick={() => editHabit(habit)}
                  >
                    <Icon name="edit" size={17} />
                  </button>
                </div>


<div className="dh-week">
                  {week.map((date) => {
                    const checked = dates.has(date);

                    const day = new Date(`${date}T12:00:00Z`);
                    const label = [
                      historyDate.format(day),
                      date === today ? "today" : null,
                      checked ? "checked in" : "no check-in",
                    ].filter(Boolean).join(", ");

                    return (
                      <div key={date} className="dh-day" role="img" aria-label={label} title={label}>
                        <div className="dh-weekday">{historyWeekday.format(day)}</div><div className="dh-letter">{historyWeekday.format(day)[0]}</div>
                        <div
                          className={
                            "dh-date" +
                            (date === today ? " today" : "") +
                            (checked ? " checked" : "")
                          }
                        >
                          {Number(date.slice(-2))}

                        </div>
                      </div>
                    );
                  })}
                </div>


<div className="dh-row">
                  <div>
                    <span className="dh-pill">
                      <Icon name="flame" size={15} /> {streak} day streak
                    </span>
                  </div>

                  <button
                    className={
                      "dh-check" + (done ? " checked" : "")
                    }
                    disabled={!canCheckIn || busy || recoveryRequired}
                    aria-label={`${done ? "Done · Undo" : "Mark today done"} for ${habit.name}`}
                    onClick={() => void toggleToday(habit)}
                  >
                    {done ? <><Icon name="check" size={14} /> Done · Undo</> : "Mark today done"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editor && (
        <Modal titleId="habit-dialog-title" onCancel={() => { if (!busy) void closeEditor() }}>
          <div className="dh-overlay">
          <section className="dh-dialog">
            <h2 id="habit-dialog-title">
              {editor.id ? "Edit habit" : "New daily habit"}
            </h2>

            {message && (
              <div
                role="alert"
                className={
                  "dh-message" +
                  (errorMessage ? " error" : "")
                }
              >
                {message}
              </div>
            )}

            <label htmlFor="habit-name">Habit name <span className="required">*</span></label>
            <input
              id="habit-name" required
              maxLength={100}
              value={editor.name}
              disabled={busy}
              placeholder="e.g. Read for 20 minutes"
              onChange={(event) =>
                setEditor({
                  ...editor,
                  name: event.target.value,
                })
              }
            />

            <label htmlFor="habit-description">
              Description (optional)
            </label>
            <textarea
              id="habit-description"
              maxLength={500}
              value={editor.description}
              disabled={busy}
              placeholder="What does success look like?"
              onChange={(event) =>
                setEditor({
                  ...editor,
                  description: event.target.value,
                })
              }
            />

            <div className="dh-muted">
              {editor.description.length}/500 characters
            </div>

            <div className="dh-actions">
              {recoveryRequired && (
                <button
                  type="button"
                  className="dh-secondary"
                  disabled={busy}
                  onClick={() => void refresh(true)}
                >
                  Reload saved habits
                </button>
              )}

              {editor.id && (
                <button
                  className="dh-danger"
                  disabled={busy || recoveryRequired}
                  onClick={() => void deleteHabit()}
                >
                  Delete habit
                </button>
              )}

              {editor.id && (
                <button
                  className="dh-secondary"
                  disabled={busy}
                  onClick={() => void reloadEditor()}
                >
                  Reload latest
                </button>
              )}

              <button
                className="dh-secondary"
                disabled={busy}
                onClick={closeEditor}
              >
                Cancel
              </button>

              <button
                className="dh-primary"
                disabled={busy || recoveryRequired || !editor.name.trim()}
                onClick={() => void saveHabit()}
              >
                {busy ? "Saving..." : "Save habit"}
              </button>
            </div>
          </section>
          </div>
        </Modal>
      )}
    </section>
  );
}
