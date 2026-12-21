import { useEffect, useRef, useState } from 'react'
import Icon, { type IconName } from './Icons'
import type { DaywiseTask } from '../types/daywise'

type Page = { label: string; icon: IconName; open: () => void }

export default function QuickFind({ pages, tasks, onOpen, onClose }: {
  pages: Page[]
  tasks: DaywiseTask[]
  onOpen: (task: DaywiseTask) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const key = query.trim().toLocaleLowerCase()
  const matches: (Page & { detail?: string })[] = [
    ...pages.filter(p => p.label.toLocaleLowerCase().includes(key)),
    ...tasks.filter(t => t.title.toLocaleLowerCase().includes(key)).map(t => ({
      label: t.title, icon: 'check-square' as const, open: () => onOpen(t),
      detail: t.status === 'open' ? 'Task' : 'Completed',
    })),
  ]
  function select(page: Page) {
    ref.current?.close()
    onClose()
    page.open()
  }
  return <dialog ref={ref} className="quick-find" aria-label="Search tasks and pages"
    onCancel={onClose} onClick={event => { if (event.target === ref.current) onClose() }}>
    <div>
      <div className="find-field"><Icon name="search" />
        <input type="search" aria-label="Search tasks and pages" placeholder="Search tasks and pages" value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && matches.length && !event.nativeEvent.isComposing) select(matches[0])
            if (event.key === 'ArrowDown') ref.current?.querySelector<HTMLButtonElement>('.find-items button')?.focus()
          }}/>
        <button className="icon-button" aria-label="Close search" onClick={onClose}><Icon name="x"/></button>
      </div>
      <div className="find-items">
        {matches.slice(0, 30).map((page, i) => <button key={i} onClick={() => select(page)}
          onKeyDown={e => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
            e.preventDefault()
            const next = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling
            if (next instanceof HTMLButtonElement) next.focus()
            else if (e.key === 'ArrowUp') ref.current?.querySelector('input')?.focus()
          }}>
          <Icon name={page.icon}/><span>{page.label}</span><small>{page.detail ?? 'Page'}</small>
        </button>)}
        {!matches.length && <p role="status">No matches. Try a different title.</p>}
        {matches.length > 30 && <p>Showing 30 results. Type more to narrow your search.</p>}
      </div>
    </div>
  </dialog>
}
