import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export function SlidingGroup({ label, className, children }: {
  label: string
  className: string
  children: ReactNode
}) {
  const group = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = group.current!
    function measure() {
      const selected = element.querySelector<HTMLElement>('button[aria-pressed=true]')
      if (!selected) return
      element.style.setProperty('--selection-left', selected.offsetLeft + 'px')
      element.style.setProperty('--selection-width', selected.offsetWidth + 'px')
      element.style.setProperty('--selection-top', selected.offsetTop + 'px')
      element.style.setProperty('--selection-height', selected.offsetHeight + 'px')
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    element.querySelectorAll('button').forEach(button => observer.observe(button))
    return () => observer.disconnect()
  }, [children])

  return <div ref={group} className={className + ' sliding-group'} role="group" aria-label={label}>
    {children}
  </div>
}

export function TaskAction({ label, name, onClick, children }: {
  label: string
  name: string
  onClick: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLButtonElement>(null)
  const [position, setPosition] = useState<{left: number; top: number} | null>(null)
  function show() {
    const rect = ref.current!.getBoundingClientRect()
    setPosition({
      left: Math.max(70, Math.min(window.innerWidth - 70, rect.left + rect.width / 2)),
      top: rect.top >= 46 ? rect.top - 40 : rect.bottom + 6,
    })
  }
  const hide = () => setPosition(null)
  useLayoutEffect(() => {
    if (!position) return
    function dismissOther(event: Event) {
      if (!ref.current?.contains(event.target as Node)) hide()
    }
    document.addEventListener('focusin', dismissOther)
    document.addEventListener('pointerover', dismissOther)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      document.removeEventListener('focusin', dismissOther)
      document.removeEventListener('pointerover', dismissOther)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [position])

  return <>
    <button ref={ref} type="button" className="icon-button" aria-label={name}
      onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
      onKeyDown={event => { if (event.key === 'Escape') hide() }}
      onClick={() => { hide(); onClick() }}>{children}</button>
    {position && createPortal(
      <span className="task-hint" role="tooltip" style={position}>{label}</span>, document.body
    )}
  </>
}
