// Bounded completion policy; server state remains authoritative.
export type CompletionState = "same" | "completed" | "changed";
export const completionDelays = [1000, 2000, 4000] as const;
export function recoverableCompletion(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; status?: number };
  if (e.status === 401 || e.status === 403 || e.code === "28000" || e.code === "42501" || e.code === "28P01") return false;
  return e.code === "P0001" || e.code === "FETCH_ERROR" ||
    e.status === 408 || e.status === 429 || (typeof e.status === "number" && e.status >= 500 && e.status <= 599);
}
export async function finalizeFocus(options: {
  attempt: () => Promise<void>;
  reconcile: () => Promise<CompletionState>;
  wait: (ms: number) => Promise<void>;
  signal: AbortSignal;
  onRetry: () => void;
}): Promise<void> {
  const { attempt, reconcile, wait, signal, onRetry } = options;
  for (let i = 0; ; i++) {
    signal.throwIfAborted();
    try { await attempt(); return; } catch (error) {
      signal.throwIfAborted();
      if (!recoverableCompletion(error)) throw error;
      const state = await reconcile();
      signal.throwIfAborted();
      if (state === "completed") return;
      if (state !== "same" || i >= completionDelays.length) throw error;
      onRetry();
      await wait(completionDelays[i]);
      signal.throwIfAborted();
      const latest = await reconcile();
      signal.throwIfAborted();
      if (latest === "completed") return;
      if (latest !== "same") throw error;
    }
  }
}
export function completionWait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}
