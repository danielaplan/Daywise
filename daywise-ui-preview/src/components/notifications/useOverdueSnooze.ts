import { useState } from 'react'

/** "Later" hides the reminder for the rest of the given calendar day. */
export function useOverdueSnooze(userId: string, today: string) {
  const storageKey = `daywise-overdue-snooze:${userId}`
  const [snoozedOn, setSnoozedOn] = useState(() => {
    try { return window.localStorage.getItem(storageKey) } catch { return null }
  })

  function snooze() {
    setSnoozedOn(today)
    try { window.localStorage.setItem(storageKey, today) } catch { /* Lasts until reload. */ }
  }

  return { snoozed: snoozedOn === today, snooze }
}
