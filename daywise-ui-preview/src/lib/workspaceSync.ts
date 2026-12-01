import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

// ==========================================
// SHARED WORKSPACE GUARDS
// ==========================================

export type LeaveState = {
  label: string;
  dirty: boolean;
  busy: boolean;
};

type WorkspaceSyncContextValue = {
  register: (
    key: symbol,
    state: LeaveState
  ) => () => void;

  isProtected: () => boolean;
};

export const WorkspaceSyncContext =
  createContext<WorkspaceSyncContextValue | null>(
    null
  );

// ==========================================
// UNSAVED CHANGES AND PENDING REQUESTS
// ==========================================

export function useLeaveGuard(
  label: string,
  dirty: boolean,
  busy = false
) {
  const context = useContext(
    WorkspaceSyncContext
  );

  const key = useRef(Symbol(label));

  useLayoutEffect(() => {
    if (!context) return;

    return context.register(
      key.current,
      {
        label,
        dirty,
        busy,
      }
    );
  }, [context, label, dirty, busy]);

  // Protect browser reload and tab closure.
  // Browsers display their own warning text.

  useEffect(() => {
    if (!dirty && !busy) return;

    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener(
      "beforeunload",
      warn
    );

    return () => {
      window.removeEventListener(
        "beforeunload",
        warn
      );
    };
  }, [dirty, busy]);
}

// ==========================================
// EVENT-DRIVEN REFRESH
// ==========================================

export function useResumeRefresh(
  callback: () => void
) {
  const context = useContext(
    WorkspaceSyncContext
  );

  const latestCallback =
    useRef(callback);

  useLayoutEffect(() => {
    latestCallback.current =
      callback;
  }, [callback]);

  useEffect(() => {
    let timer: number | undefined;

    function scheduleRefresh() {
      if (document.hidden) return;

      if (timer !== undefined) {
        window.clearTimeout(timer);
      }

      // Combine focus, visibility and online
      // events that arrive close together.

      timer = window.setTimeout(() => {
        timer = undefined;

        if (document.hidden) return;

        // Do not interrupt an editor or write.

        if (context?.isProtected()) {
          return;
        }

        latestCallback.current();
      }, 300);
    }

    window.addEventListener(
      "focus",
      scheduleRefresh
    );

    window.addEventListener(
      "online",
      scheduleRefresh
    );

    document.addEventListener(
      "visibilitychange",
      scheduleRefresh
    );

    return () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }

      window.removeEventListener(
        "focus",
        scheduleRefresh
      );

      window.removeEventListener(
        "online",
        scheduleRefresh
      );

      document.removeEventListener(
        "visibilitychange",
        scheduleRefresh
      );
    };
  }, [context]);
}

// ==========================================
// LOCAL WORKSPACE CLOCK
// ==========================================

export function useWorkspaceClock() {
  const [clock, setClock] =
    useState(() => Date.now());

  useEffect(() => {
    function tick() {
      if (!document.hidden) {
        setClock(Date.now());
      }
    }

    const timer =
      window.setInterval(
        tick,
        15000
      );

    window.addEventListener(
      "focus",
      tick
    );

    document.addEventListener(
      "visibilitychange",
      tick
    );

    return () => {
      window.clearInterval(timer);

      window.removeEventListener(
        "focus",
        tick
      );

      document.removeEventListener(
        "visibilitychange",
        tick
      );
    };
  }, []);

  return clock;
}
