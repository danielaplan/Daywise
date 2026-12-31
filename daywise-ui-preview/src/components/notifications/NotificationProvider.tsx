import { useCallback, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { NotificationContext } from './context'
import type { Toast, ToastInput } from './context'

const MAX_TRANSIENT = 3

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [polite, setPolite] = useState({ id: 0, text: '' })
  const [assertive, setAssertive] = useState({ id: 0, text: '' })
  const nextId = useRef(0)

  const notify = useCallback((input: ToastInput) => {
    const id = ++nextId.current
    const announcement = {
      id,
      text: input.action ? `${input.message} ${input.action.label} is available in notifications.` : input.message,
    }
    if (input.kind === 'error') setAssertive(announcement)
    else setPolite(announcement)

    setToasts(current => {
      // A newer message about the same thing replaces the older one.
      // Errors stay until dismissed, or until a newer error replaces them.
      const kept = current.filter(t => !input.key || t.key !== input.key || (t.kind === 'error' && input.kind !== 'error'))
      const next: Toast[] = [...kept, { ...input, id }]
      const transient = next.filter(t => t.kind === 'success' || t.kind === 'info')
      const excess = new Set(transient.slice(0, Math.max(0, transient.length - MAX_TRANSIENT)).map(t => t.id))
      return next.filter(t => !excess.has(t.id))
    })
  }, [])

  const dismiss = useCallback((id: number) => {
    setToasts(current => current.filter(t => t.id !== id))
  }, [])

  const dismissKey = useCallback((key: string) => {
    setToasts(current => current.filter(t => t.key !== key))
  }, [])

  const value = useMemo(() => ({ toasts, notify, dismiss, dismissKey }), [toasts, notify, dismiss, dismissKey])

  return (
    <NotificationContext.Provider value={value}>
      {children}
      {/* Always mounted so screen readers notice text changes. */}
      <div className="dw-sr-only" aria-live="polite" aria-atomic="true"><span key={polite.id}>{polite.text}</span></div>
      <div className="dw-sr-only" aria-live="assertive" aria-atomic="true"><span key={assertive.id}>{assertive.text}</span></div>
    </NotificationContext.Provider>
  )
}
