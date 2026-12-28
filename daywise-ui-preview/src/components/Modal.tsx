import { useLayoutEffect, useRef, type ReactNode } from 'react'

export default function Modal({ children, titleId, onCancel }: {
  children: ReactNode
  titleId: string
  onCancel: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog ref={ref} className="workspace-modal" aria-labelledby={titleId}
      onCancel={event => {
        event.preventDefault()
        onCancel()
      }}
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key !== 'Tab') return
        const fields = event.currentTarget.querySelectorAll<HTMLElement>(
          'input:enabled, textarea:enabled, button:enabled, select:enabled'
        )
        const first = fields[0]
        const last = fields[fields.length - 1]
        if (document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault()
          const target = event.shiftKey ? last : first
          target?.focus()
        }
      }}>
      {children}
    </dialog>
  )
}
