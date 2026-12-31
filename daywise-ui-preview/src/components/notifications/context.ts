import { createContext, useContext } from 'react'

export type ToastKind = 'success' | 'error' | 'warning' | 'info'

export type ToastInput = {
  kind: ToastKind
  message: string
  /** Messages with the same key replace each other. */
  key?: string
  action?: { label: 'Undo' | 'Retry'; run: () => void }
}

export type Toast = ToastInput & { id: number }

export const NotificationContext = createContext<{
  toasts: Toast[]
  notify: (input: ToastInput) => void
  dismiss: (id: number) => void
  dismissKey: (key: string) => void
} | null>(null)

export function useNotifications() {
  const context = useContext(NotificationContext)
  if (!context) throw new Error('NotificationProvider is missing')
  return context
}
