export function parseFocusDuration(minutes: string, seconds: string): number | null {
  if (!/^\d+$/.test(minutes) || !/^\d+$/.test(seconds)) return null;
  const m = Number(minutes), s = Number(seconds);
  const total = m * 60 + s;
  return Number.isInteger(m) && Number.isInteger(s) && m >= 0 && m <= 120 && s >= 0 && s <= 59 && total >= 1 && total <= 7200 ? total : null;
}

export function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

// Both schemas expose timestamps; derive the exact planned duration without
// selecting a column that does not yet exist in production.
export function sessionDuration(session: { started_at: string; target_ends_at: string; target_minutes: number }): number {
  const seconds = (Date.parse(session.target_ends_at) - Date.parse(session.started_at)) / 1000;
  return Number.isInteger(seconds) && seconds >= 1 && seconds <= 7200 ? seconds : session.target_minutes * 60;
}

export function adjustFocusField(value: string, delta: number, max: number): string {
  const n = /^\d+$/.test(value) ? Number(value) : 0;
  return String(Math.max(0, Math.min(max, n + delta))).padStart(2, "0");
}

export function formatAggregateDuration(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const remainder = total % 60;
  const parts = [];
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (remainder) parts.push(`${remainder}s`);
  return parts.join(" ") || "0m";
}
