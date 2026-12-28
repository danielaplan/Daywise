import { useActionDialog } from './ActionDialog'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { parseFocusDuration, formatCountdown, sessionDuration, adjustFocusField, formatAggregateDuration } from "../lib/focusDuration";
import { finalizeFocus, completionWait } from "../lib/focusCompletion";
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

const SESSION_COLUMNS =
  "id,target_minutes,status,started_at,target_ends_at,ended_at,version";

const PRESETS = [1, 15, 25, 50];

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

function AnimatedClock({ value }: { value: string }) {
  const prevRef = useRef(value);
  const [pair, setPair] = useState({ oldVal: value, newVal: value, tick: 0 });
  useEffect(() => {
    if (value !== prevRef.current) {
      setPair((current) => ({ oldVal: prevRef.current, newVal: value, tick: current.tick + 1 }));
      prevRef.current = value;
    }
  }, [value]);
  let stagger = 0;
  return (
    <span className="t-digit-group is-animating" key={pair.tick}>
      {pair.newVal.split("").map((ch, i) => {
        if (pair.oldVal[i] === ch) {
          return <span key={i} className="t-digit" data-same>{ch}</span>;
        }
        const st = stagger > 0 ? Math.min(stagger, 2) : 0;
        stagger++;
        return (
          <span key={i} className="t-digit-slot" data-stagger={st || undefined}>
            <span className="t-digit-old" aria-hidden="true">{pair.oldVal[i] ?? ""}</span>
            <span className="t-digit">{ch}</span>
          </span>
        );
      })}
    </span>
  );
}

const css = `
:root {
  --digit-dur: 600ms;
  --digit-exit-dur: 155ms;
  --digit-enter-delay: 50ms;
  --digit-stagger: 40ms;
  --digit-distance: 0.52em;
  --digit-exit-distance: 0.52em;
  --digit-blur: max(0.067em, 0.171em - 2.1px);
  --digit-lift: 0.125em;
  --digit-start-scale: 0.7;
  --digit-peak: 1.03;
}
.t-digit-group { display: inline-flex; align-items: baseline; justify-content: center; font-variant-numeric: tabular-nums; }
.t-digit-slot { position: relative; display: inline-block; }
.t-digit-old { position: absolute; inset: 0; text-align: center; pointer-events: none; }
.t-digit { display: inline-block; will-change: transform, opacity, filter; }
.t-digit-group.is-animating .t-digit {
  animation: t-digit-in var(--digit-dur) linear both;
  animation-delay: calc(var(--digit-stagger) * var(--digit-i, 0) + var(--digit-enter-delay));
}
.t-digit-group.is-animating .t-digit-old {
  animation: t-digit-out var(--digit-exit-dur) linear both;
  animation-delay: calc(var(--digit-stagger) * var(--digit-i, 0));
}
.t-digit-group.is-animating [data-stagger="1"] { --digit-i: 1; }
.t-digit-group.is-animating [data-stagger="2"] { --digit-i: 2; }
.t-digit-group.is-animating .t-digit[data-same] { animation: none; }
@keyframes t-digit-in {
  0% { transform: translateY(calc(var(--digit-distance) * 1 + var(--digit-lift) * 0)) scale(var(--digit-start-scale)); opacity: 0; filter: blur(calc(var(--digit-blur) * 1)); }
  10% { transform: translateY(calc(var(--digit-distance) * 0.755 + var(--digit-lift) * 0.648)) scale(var(--digit-start-scale)); opacity: 0.245; filter: blur(calc(var(--digit-blur) * 1)); }
  20% { transform: translateY(calc(var(--digit-distance) * 0.206 + var(--digit-lift) * 0.792)) scale(calc(1 + (var(--digit-start-scale) - 1) * 0.792)); opacity: 0.794; filter: blur(calc(var(--digit-blur) * 0.9)); }
  30% { transform: translateY(calc(var(--digit-distance) * 0 + var(--digit-lift) * 0.033)) scale(calc(1 + (var(--digit-start-scale) - 1) * 0.033)); opacity: 1; filter: blur(calc(var(--digit-blur) * 0.6)); }
  40% { transform: translateY(calc(var(--digit-distance) * 0 + var(--digit-lift) * -0.272)) scale(calc(1 + (var(--digit-peak) - 1) * 0.997)); opacity: 1; filter: blur(calc(var(--digit-blur) * 0.3)); }
  50% { transform: translateY(calc(var(--digit-distance) * 0 + var(--digit-lift) * -0.146)) scale(calc(1 + (var(--digit-peak) - 1) * 0.535)); opacity: 1; filter: blur(0); }
  65% { transform: translateY(calc(var(--digit-distance) * 0 + var(--digit-lift) * 0.05)) scale(calc(1 + (var(--digit-peak) - 1) * -0.185)); opacity: 1; filter: blur(0); }
  80% { transform: translateY(calc(var(--digit-distance) * 0 + var(--digit-lift) * 0.016)) scale(calc(1 + (var(--digit-peak) - 1) * -0.057)); opacity: 1; filter: blur(0); }
  100% { transform: translateY(0) scale(1); opacity: 1; filter: blur(0); }
}
@keyframes t-digit-out {
  0% { transform: translateY(0) scale(1); opacity: 1; filter: blur(0); }
  30% { transform: translateY(calc(var(--digit-exit-distance) * -0.112)) scale(calc(1 + (var(--digit-start-scale) - 1) * 0.112)); opacity: 1; filter: blur(calc(var(--digit-blur) * 0.112)); }
  50% { transform: translateY(calc(var(--digit-exit-distance) * -0.5)) scale(calc(1 + (var(--digit-start-scale) - 1) * 0.5)); opacity: 0.833; filter: blur(calc(var(--digit-blur) * 0.5)); }
  70% { transform: translateY(calc(var(--digit-exit-distance) * -0.888)) scale(calc(1 + (var(--digit-start-scale) - 1) * 0.888)); opacity: 0.187; filter: blur(calc(var(--digit-blur) * 0.888)); }
  100% { transform: translateY(calc(var(--digit-exit-distance) * -1)) scale(var(--digit-start-scale)); opacity: 0; filter: blur(calc(var(--digit-blur) * 1)); }
}
@media (prefers-reduced-motion: reduce) {
  .t-digit-group .t-digit { animation: none !important; }
  .t-digit-group .t-digit-old { display: none; }
}
 .dw-focus {
  max-width: 1150px; margin: 0 auto; padding: 24px 16px 90px;
  color: var(--dw-text); container: focus / inline-size;
}
.dw-focus * { box-sizing: border-box; }
.dw-focus button, .dw-focus input { font: inherit; }
.dw-focus button { cursor: pointer; }
.dw-focus button:disabled { opacity: .5; cursor: not-allowed; }
.dw-focus :is(button,input):focus-visible { outline: 2px solid var(--dw-focus-ring); outline-offset: 2px; }
.df-header { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:16px; }
.df-eyebrow { color:var(--dw-primary); font-size:11px; letter-spacing:.12em; font-weight:800; }
.df-header h1 { font-size:30px; margin:4px 0; }
.df-muted { font-size:13px; color:var(--dw-text-muted); line-height:1.5; }
.df-daily-summary { margin:16px 0; padding:12px; background:var(--dw-surface-soft); border-radius:12px; }
.df-daily-summary h3 { font-size:14px; margin:0 0 12px; }
.df-daily-metrics { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }
.df-daily-metrics strong,.df-daily-metrics span { display:block; overflow-wrap:anywhere; }
.df-daily-metrics strong { font-size:20px; font-variant-numeric:tabular-nums; }
.df-daily-metrics span { font-size:12px; color:var(--dw-text-muted); }
.df-layout { display:grid; grid-template-columns:minmax(0,1.4fr) minmax(0,1fr); gap:16px; align-items:start; }
.df-card { min-width:0; background:var(--dw-surface); border:1px solid var(--dw-border); border-radius:var(--dw-radius-card); padding:20px; box-shadow:var(--dw-shadow-card); }
.df-timer-card { text-align:center; container: focus-timer / inline-size; }
.df-section-title { font-size:16px; font-weight:700; margin:0 0 8px; }
.df-presets { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:4px; padding:4px; background:var(--dw-surface-soft); border-radius:24px; margin:12px auto; max-width:340px; }
.dw-focus .df-preset { border:0; border-radius:999px; background:transparent; color:var(--dw-text); min-height:44px; padding:4px; font-size:12px; white-space:nowrap; }
.dw-focus .df-preset.selected { background:var(--dw-primary); color:var(--dw-on-primary); }
.df-ring { width:100%; max-width:340px; aspect-ratio:1; margin:8px auto; position:relative; }
.df-ring > svg { display:block; width:100%; height:100%; overflow:visible; }
.df-clock-content { position:absolute; inset:12%; display:flex; flex-direction:column; justify-content:center; align-items:center; gap:4px; }
.df-clock { font-size:clamp(28px,12cqi,48px); font-weight:700; font-variant-numeric:tabular-nums; line-height:1.1; }
.df-edit-clock { display:flex; align-items:center; justify-content:center; gap:2px; width:100%; }
.df-minute { display:flex; flex-direction:column; align-items:center; width:52%; min-width:0; }
.dw-focus :is(.df-minute,.df-seconds) input { width:100%; min-width:0; text-align:center; border:0; background:transparent; color:var(--dw-text); font-size:clamp(28px,12cqi,48px); font-weight:700; font-variant-numeric:tabular-nums; padding:0; appearance:textfield; }
.df-minute input::-webkit-inner-spin-button,.df-minute input::-webkit-outer-spin-button { appearance:none; margin:0; }
.df-seconds { display:flex; flex-direction:column; align-items:center; width:38%; }
.df-unit { font-size:10px; color:var(--dw-text-muted); }
.dw-focus .df-arrow { width:44px; height:44px; border:0; border-radius:50%; background:transparent; color:var(--dw-primary); font-size:20px; line-height:1; }
.df-minute,.df-seconds { touch-action:pan-x; }
.df-actions { display:flex; justify-content:center; gap:8px; margin:4px 0; }
.dw-focus .df-primary,.dw-focus .df-danger { min-height:44px; border-radius:999px; padding:8px 14px; font-size:13px; font-weight:700; }
.df-primary { border:0; background:var(--dw-primary); color:var(--dw-on-primary); }
.df-primary:not(:disabled):hover { background:var(--dw-primary-hover); }
.df-danger { border:1px solid var(--dw-danger-border); background:var(--dw-danger-bg); color:var(--dw-danger); }
.df-progress,.df-leaf { transition:stroke-dashoffset .25s linear, transform .25s linear; }
@media (prefers-reduced-motion:reduce) { .df-progress,.df-leaf { transition:none; } }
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
  border-bottom: 1px solid var(--dw-divider);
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
  background: var(--dw-focus-bg-2);
  color: var(--dw-focus-text-6);
}

.df-status.canceled {
  background: var(--dw-focus-bg-3);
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
  background: var(--dw-focus-bg-4);
  color: var(--dw-focus-text-7);
}

@container focus (max-width: 760px) { .df-layout { grid-template-columns:minmax(0,1fr); } }
@container focus (max-width: 400px) { .df-card { padding:12px; } .df-header h1 { font-size:25px; } .df-history-item { flex-wrap:wrap; } }
@container focus-timer (max-width: 270px) { .df-presets { grid-template-columns:repeat(2,minmax(0,1fr)); border-radius:18px; } .df-clock-content { inset:8%; gap:0; } }
@media (max-width: 767px) { .dw-focus { padding:12px 8px 100px; } }
@supports not (container-type:inline-size) { @media (max-width:1000px) { .df-layout { grid-template-columns:minmax(0,1fr); } } }

/* WP-05C.2 visual refinement */
.df-ring { max-width:400px; }
.df-edit-clock { display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); gap:3px; align-items:center; max-width:230px; }
.df-minute,.df-seconds { width:100%; min-width:0; }
.df-minute { display:grid; grid-template-rows:44px auto auto 44px; justify-items:center; }
.df-seconds { display:grid; grid-template-rows:44px auto auto 44px; justify-items:center; }
.df-seconds .df-clock { grid-row:2; }
.df-seconds .df-unit { grid-row:3; }
.df-clock,.dw-focus :is(.df-minute,.df-seconds) input { font-size:clamp(24px,10cqi,48px); line-height:1.15; }
.dw-focus :is(.df-minute,.df-seconds) input { font-family:inherit; }
.df-edit-clock > .df-clock { transform:translateY(-8px); }
.dw-focus .df-arrow { display:grid; place-items:center; }
.df-arrow:not(:disabled):hover { background:var(--dw-surface-soft); }
.dw-focus .df-primary { display:inline-flex; align-items:center; justify-content:center; gap:6px; min-width:132px; max-width:100%; padding:8px 16px; }
@container focus-timer (max-width:270px) {
 .df-clock-content { inset:8%; }
 .df-edit-clock { max-width:170px; }
 .df-clock,.dw-focus :is(.df-minute,.df-seconds) input { font-size:clamp(22px,10cqi,30px); }
 .dw-focus .df-primary,.dw-focus .df-danger { min-width:0; padding:8px 10px; font-size:12px; }
}

`;

export default function FocusPage({
  timezone = "UTC",
}: FocusPageProps) {
  const { confirm } = useActionDialog()
  const [duration, setDuration] = useState("25");
  const [secondsInput, setSecondsInput] = useState("00");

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
  const completionLifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    completionLifetime.current = controller;
    return () => { controller.abort(); completionLifetime.current = null; };
  }, []);

  useLeaveGuard(
    "Focus request",
    false,
    busy
  );

  const minutes = Number(duration);
  const seconds = Number(secondsInput);
  const parsedDuration = parseFocusDuration(duration, secondsInput);
  const validDuration = parsedDuration !== null;
  // Precision creation requires explicit development activation and database permission.
  const precisionEnabled =
    import.meta.env.DEV &&
    import.meta.env.VITE_FOCUS_PRECISION_ENABLED === "true";

  const canStart =
    parsedDuration !== null &&
    (precisionEnabled || parsedDuration % 60 === 0);
  const targetSeconds = active ? sessionDuration(active) : parsedDuration ?? 0;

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
  const touchY = useRef<number | null>(null);
  const secondTouchY = useRef<number | null>(null);
  const minuteInput = useRef<HTMLInputElement>(null);
  const secondInput = useRef<HTMLInputElement>(null);
  const adjustMinutes = useCallback((delta: number) => {
    if (active || busy) return;
    setDuration(value => adjustFocusField(value, delta, seconds > 0 ? 119 : 120));
  }, [active, busy, seconds]);
  const adjustSeconds = useCallback((delta: number) => {
    if (!precisionEnabled || active || busy) return;
    setSecondsInput(value => adjustFocusField(value, delta, minutes >= 120 ? 0 : 59));
  }, [active, busy, minutes, precisionEnabled]);
  useEffect(() => {
    if (active || busy) return;
    const bindings = [[minuteInput.current, adjustMinutes], [secondInput.current, adjustSeconds]] as const;
    const cleanup = bindings.map(([input, adjust]) => {
      const wheel = (event: WheelEvent) => {
        if (document.activeElement !== input || event.deltaY === 0) return;
        event.preventDefault();
        adjust(event.deltaY < 0 ? 1 : -1);
      };
      input?.addEventListener("wheel", wheel, { passive: false });
      return () => input?.removeEventListener("wheel", wheel);
    });
    return () => cleanup.forEach(remove => remove());
  }, [active, busy, loading, adjustMinutes, adjustSeconds]);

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
    return {
      active: (activeResult.data ?? null) as FocusSession | null,
      history: (historyResult.data ?? []) as FocusSession[],
    };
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
    if (!canStart || parsedDuration === null || active || !ready) return;

    await runAction(async () => {
      const { data, error } = precisionEnabled
        ? await neon.rpc("start_focus_session_seconds", {
            p_target_seconds: parsedDuration,
          })
        : await neon.rpc("start_focus_session", {
            p_target_minutes: parsedDuration / 60,
          });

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
      const signal = completionLifetime.current?.signal;
      if (!signal || signal.aborted) return;
      await runAction(async () => {
        await finalizeFocus({
          signal,
          attempt: async () => {
            const { data, error } = await neon.rpc("complete_focus_session", {
              p_session_id: session.id,
              p_expected_version: session.version,
            });
            if (error) throw Object.assign(new Error(error.message), error);
            if (Number(data) !== Number(session.version) + 1) {
              throw Object.assign(new Error("Unexpected saved session version."), { code: "P0001" });
            }
          },
          reconcile: async () => {
            const latest = await loadSessions();
            if (latest.history.some(row => row.id === session.id && row.status === "completed")) return "completed";
            if (latest.active?.id === session.id && Number(latest.active.version) === Number(session.version)) return "same";
            return "changed";
          },
          wait: ms => completionWait(ms, signal),
          onRetry: () => setNotice({ text: "Finalizing session…", error: false }),
        });
        return "Focus session completed. Great work!";
      });
    },
    [runAction, loadSessions]
  );

  // Automatically finalize expired sessions,
  // including sessions recovered after refresh.

  useEffect(() => {
    if (
      !active ||
      !ready ||
      actionLock.current ||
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

    const expiresAt = Date.parse(session.target_ends_at);
    const confirmed = await confirm({
      title: "End focus session early?",
      message: "This session will be saved as canceled in your history.",
      icon: "timer",
      cancel: "Keep focusing",
      action: "End session",
      expiresAt,
    });

    if (!confirmed || Date.now() >= expiresAt) return;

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
  // PAGE
  // ==========================================

  // Match Insights: completed sessions are attributed to their planned end date.
  const dayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  const todayKey = dayFormatter.format(new Date(now));
  const todayCompleted = history.filter(session => session.status === "completed" && dayFormatter.format(new Date(session.target_ends_at)) === todayKey);
  const todaySeconds = todayCompleted.reduce((sum, session) => sum + sessionDuration(session), 0);

  return (
    <section className="dw-focus">
      <style>{css}</style>

      <header className="df-header">
        <h1>Focus</h1>

        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy || loading}
          onClick={() => void refreshSessions()}
        >
          Refresh sessions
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

            <div className="df-ring">
              <svg viewBox="0 0 210 210" aria-hidden="true" focusable="false">
                <circle
                  cx="105"
                  cy="105"
                  r="90"
                  fill="none"
                  stroke="var(--dw-primary-soft)"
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
                  className="df-progress"
                />
                <g className="df-leaf" transform={`rotate(${remainingRatio * 360} 105 105)`}>
                  <path d="M105 16 Q91 2 117 3 Q120 16 105 16" fill="var(--dw-primary)" />
                  <path d="M101 20 L114 6" stroke="var(--dw-on-primary)" strokeWidth="1" fill="none" />
                </g>
              </svg>

              <div className="df-clock-content">
                {active ? (
                  <div className="df-clock" role="timer" aria-label="Time remaining"><AnimatedClock value={formatCountdown(remainingSeconds)} /></div>
                ) : (
                  <div className="df-edit-clock">
                    <div className="df-minute"
                      onTouchStart={(event) => { touchY.current = event.touches[0]?.clientY ?? null; }}
                      onTouchMove={(event) => {
                        const y = event.touches[0]?.clientY;
                        if (y === undefined || touchY.current === null) return;
                        const delta = touchY.current - y;
                        if (Math.abs(delta) >= 18) { adjustMinutes(delta > 0 ? 1 : -1); touchY.current = y; }
                      }}
                      onTouchEnd={() => { touchY.current = null; }}
                      onTouchCancel={() => { touchY.current = null; }}>
                      <button type="button" className="df-arrow" aria-label="Increase minutes" disabled={busy || minutes >= (seconds > 0 ? 119 : 120)} onClick={() => adjustMinutes(1)}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 15 12 9 18 15" /></svg></button>
                      <input ref={minuteInput} type="text" role="spinbutton" aria-valuemin={0} aria-valuemax={120} aria-valuenow={Number.isFinite(minutes) ? minutes : undefined} inputMode="numeric" aria-label="Focus duration in minutes" aria-invalid={!validDuration} value={duration} disabled={busy}
                        onChange={(event) => setDuration(event.target.value)}
                        onKeyDown={(event) => { if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); adjustMinutes(event.key === "ArrowUp" ? 1 : -1); } }}
                        onFocus={(event) => event.currentTarget.select()}
                        onBlur={() => { if (duration === "") setDuration("00"); else if (/^\d+$/.test(duration) && minutes >= 0 && minutes <= 120) setDuration(String(minutes).padStart(2, "0")); }} />
                      <span className="df-unit">MIN</span>
                      <button type="button" className="df-arrow" aria-label="Decrease minutes" disabled={busy || minutes <= 0} onClick={() => adjustMinutes(-1)}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg></button>
                    </div>
                    <span className="df-clock" aria-hidden="true">:</span>
                    <div className="df-seconds" data-fixed={!precisionEnabled}
                      onTouchStart={(event) => { secondTouchY.current = event.touches[0]?.clientY ?? null; }}
                      onTouchMove={(event) => {
                        const y = event.touches[0]?.clientY;
                        if (y === undefined || secondTouchY.current === null) return;
                        const delta = secondTouchY.current - y;
                        if (Math.abs(delta) >= 18) { adjustSeconds(delta > 0 ? 1 : -1); secondTouchY.current = y; }
                      }}
                      onTouchEnd={() => { secondTouchY.current = null; }}
                      onTouchCancel={() => { secondTouchY.current = null; }}>
                      <button type="button" className="df-arrow" aria-label="Increase seconds" disabled={!precisionEnabled || busy || seconds >= (minutes >= 120 ? 0 : 59)} onClick={() => adjustSeconds(1)}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 15 12 9 18 15" /></svg></button>
                      <input ref={secondInput} type="text" role="spinbutton" aria-valuemin={0} aria-valuemax={59} aria-valuenow={Number.isFinite(seconds) ? seconds : undefined} inputMode="numeric" aria-label="Focus duration in seconds" aria-invalid={!validDuration} value={secondsInput} disabled={!precisionEnabled || busy}
                        onChange={(event) => setSecondsInput(event.target.value)}
                        onKeyDown={(event) => { if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); adjustSeconds(event.key === "ArrowUp" ? 1 : -1); } }}
                        onFocus={(event) => event.currentTarget.select()}
                        onBlur={() => { if (secondsInput === "") setSecondsInput("00"); else if (/^\d+$/.test(secondsInput) && seconds >= 0 && seconds <= 59) setSecondsInput(String(seconds).padStart(2, "0")); }} />
                      <span className="df-unit">SEC</span>
                      <button type="button" className="df-arrow" aria-label="Decrease seconds" disabled={!precisionEnabled || busy || seconds <= 0} onClick={() => adjustSeconds(-1)}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg></button>
                    </div>
                  </div>
                )}
            <div className="df-actions">
              {!active ? (
                <button
                  type="button"
                  className="df-primary"
                  disabled={
                    busy ||
                    !ready ||
                    !canStart
                  }
                  onClick={() =>
                    void startSession()
                  }
                >
                  {busy
                    ? "Please wait..."
                    : <><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M8 5v14l11-7z" /></svg>Start focus</>}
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

              </div>
            </div>
            <div className="df-presets" role="group" aria-label="Focus duration presets">
              {PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={
                    "df-preset" +
                    (
                      (active ? sessionDuration(active) : parsedDuration)
                        === preset * 60
                        ? " selected"
                        : ""
                    )
                  }
                  aria-pressed={(active ? sessionDuration(active) : parsedDuration) === preset * 60}
                  disabled={Boolean(active) || busy}
                  onClick={() => { setDuration(String(preset).padStart(2, "0")); setSecondsInput("00"); }}
                >
                  {preset} min
                </button>
              ))}
            </div>

            {!active && !validDuration && <p className="df-muted" role="status">{precisionEnabled ? "Enter a duration from 00:01 to 120:00." : "Enter 1 to 120 whole minutes."}</p>}
            {!active && !precisionEnabled && <p className="df-muted" role="status">Whole minutes only. Seconds are fixed at 00.</p>}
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

                <p>
                  Your session is saved and can recover
                  after a page refresh.
                </p>
              </div>
            ) : null}
          </section>

          <section className="df-card">
            <h2 className="df-section-title">
              Session history
            </h2>

            <div className="df-muted">
              Last 50 finished sessions in your workspace time zone.
            </div>

            {ready && <div className="df-daily-summary">
              <h3>Today in recent history</h3>
              <div className="df-daily-metrics">
                <div><strong>{formatAggregateDuration(todaySeconds)}</strong><span>Completed focus</span></div>
                <div><strong>{todayCompleted.length}</strong><span>Completed sessions</span></div>
              </div>
            </div>}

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
                      {formatCountdown(sessionDuration(session))} focus
                    </div>

                    <div className="df-muted">
                      {formatSessionDate(
                        session.started_at,
                        timezone
                      )}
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
    </section>
  );
}
