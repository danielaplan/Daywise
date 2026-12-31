import { useEffect, useRef, useState } from 'react'
import Icon from '../Icons'
import type { IconName } from '../Icons'
import { useNotifications } from './context'
import type { Toast, ToastKind } from './context'
import './notifications.css'

const icons: Record<ToastKind, IconName> = { success: 'check', error: 'alert', warning: 'alert', info: 'alert' }
const labels: Record<ToastKind, string> = { success: 'Success', error: 'Error', warning: 'Warning', info: 'Information' }

/** Errors and warnings return null: they wait for the person to dismiss them. */
function duration(toast: Toast) {
  if (toast.kind === 'error' || toast.kind === 'warning') return null
  return toast.action ? 8000 : 5000
}

function ToastItem({ toast, paused, actionsDisabled, onClose }: {
  toast: Toast; paused: boolean; actionsDisabled: boolean; onClose: (element: HTMLElement | null) => void
}) {
  const element = useRef<HTMLLIElement>(null)
  const remaining = useRef(duration(toast))
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const stopped = paused || hovered || focused
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })

  useEffect(() => {
    if (stopped || remaining.current === null) return
    const started = Date.now()
    const timer = window.setTimeout(() => close.current(element.current), remaining.current)
    return () => {
      window.clearTimeout(timer)
      if (remaining.current !== null) remaining.current = Math.max(0, remaining.current - (Date.now() - started))
    }
  }, [stopped])

  return (
    <li ref={element} data-id={toast.id} className={`dw-toast dw-toast--${toast.kind}`}
      onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(element.current) } }}>
      <span className="dw-toast__icon"><Icon name={icons[toast.kind]} size={16} /></span>
      <p><span className="dw-sr-only">{labels[toast.kind]}: </span>{toast.message}</p>
      {toast.action && <button type="button" className="dw-toast__action" disabled={actionsDisabled}
        onClick={() => { const run = toast.action!.run; onClose(element.current); run() }}>{toast.action.label}</button>}
      <button type="button" className="dw-toast__close" aria-label={`Dismiss: ${toast.message}`} onClick={() => onClose(element.current)}>
        <Icon name="x" size={16} />
      </button>
    </li>
  )
}

export default function ToastViewport({ hidden, actionsDisabled }: { hidden: boolean; actionsDisabled: boolean }) {
  const { toasts, dismiss } = useNotifications()
  const [tabHidden, setTabHidden] = useState(() => document.hidden)

  useEffect(() => {
    const update = () => setTabHidden(document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])

  function close(id: number, element: HTMLElement | null) {
    // Keep keyboard users in place when the focused message is removed.
    if (element?.contains(document.activeElement)) {
      const other = element.parentElement?.querySelector<HTMLButtonElement>(`li.dw-toast:not([data-id="${id}"]) button:not(:disabled)`)
      const target = other && !element.contains(other) ? other : document.getElementById('workspace-main')
      target?.focus({ preventScroll: true })
    }
    dismiss(id)
  }

  // Stays mounted while hidden so each message keeps its remaining time.
  return (
    <section className="dw-toasts" aria-label="Notifications" hidden={hidden}>
      <ul>
        {toasts.map(toast => <ToastItem key={toast.id} toast={toast} paused={hidden || tabHidden}
          actionsDisabled={actionsDisabled} onClose={element => close(toast.id, element)} />)}
      </ul>
    </section>
  )
}
