import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import Icon, { type IconName } from './Icons'
import type { DaywiseTask } from '../types/daywise'
import './QuickFind.css'

type Page = { label: string; icon: IconName; open: () => void }
type Command = Page & { id: string; group: string; detail?: string }

function score(label: string, query: string) {
  const text = label.toLocaleLowerCase()
  if (text === query) return 0
  if (text.startsWith(query)) return 1
  if (text.includes(query)) return 2

  // Allow skipped letters, preferring tighter matches.
  let cursor = 0
  for (const letter of query) {
    const next = text.indexOf(letter, cursor)
    if (next < 0) return Infinity
    cursor = next + letter.length
  }
  return 3 + cursor
}

export default function QuickFind({ pages, tasks, onOpen, onNew, onClose }: {
  pages: Page[]
  tasks: DaywiseTask[]
  onOpen: (task: DaywiseTask) => void
  onNew: () => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState('')
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  const key = query.trim().toLocaleLowerCase()
  const matches = useMemo(() => {
    const commands: Command[] = [
      { id: 'new', group: 'Actions', label: 'Add task', icon: 'plus', open: onNew },
      ...pages.map(page => ({ ...page, group: 'Pages', id: page.label })),
      ...tasks.map(task => ({
        id: task.id, label: task.title, icon: 'check-square' as const, open: () => onOpen(task),
        group: 'Tasks', detail: task.status === 'open' ? 'Open' : 'Completed',
      })),
    ]
    if (!key) return commands
    return commands.map(command => ({ command, rank: score(command.label, key) }))
      .filter(item => Number.isFinite(item.rank))
      .sort((a, b) => a.rank - b.rank)
      .map(item => item.command)
  }, [pages, tasks, onNew, onOpen, key])

  const visible = matches.slice(0, 30)
  const index = Math.max(0, visible.findIndex(item => item.id === activeId))
  const active = visible[index]
  useLayoutEffect(() => {
    const list = results.current!
    const row = list.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!row) return
    if (index === 0) list.scrollTop = 0
    else row.scrollIntoView({ block: 'nearest' })
    list.style.setProperty('--row-y', row.offsetTop + 'px')
    list.style.setProperty('--row-height', row.offsetHeight + 'px')
  }, [index, key, active?.id])

  function close() {
    ref.current?.close()
    onClose()
  }

  function select(command: Command) {
    close()
    command.open()
  }

  return <dialog ref={ref} className="quick-find" aria-label="Command palette"
    onCancel={event => { event.preventDefault(); close() }} onClick={event => { if (event.target === ref.current) close() }}>
    <div>
      <div className="find-field"><Icon name="search" />
        <input role="combobox" aria-label="Search tasks and pages" autoComplete="off"
          aria-controls="find-results" aria-expanded="true" aria-autocomplete="list"
          aria-activedescendant={active ? 'find-option-' + index : undefined}
          placeholder="Search pages, tasks and actions…" value={query}
          onChange={event => { setQuery(event.target.value); setActiveId('') }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || !active) return
            if (event.key === 'Enter') {
              event.preventDefault()
              select(active)
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const step = event.key === 'ArrowDown' ? 1 : -1
              setActiveId(visible[(index + step + visible.length) % visible.length].id)
            }
          }}/>
        <button className="icon-button" aria-label="Close search" onClick={close}><Icon name="x"/></button>
      </div>
      <div ref={results} id="find-results" role="listbox" aria-label="Results" className="find-items">
        {visible.map((item, i) => <div key={item.id} role="presentation">
          {(!key && item.group !== visible[i-1]?.group) &&
            <div className="find-category" role="presentation">{item.group}</div>}
          <div role="option" id={'find-option-' + i} aria-selected={i === index}
            onPointerMove={() => setActiveId(item.id)}
            onMouseDown={event => event.preventDefault()} onClick={() => select(item)}>
            <Icon name={item.icon} size={18}/><span>{item.label}</span>
            <small>{item.detail ?? (item.group === 'Pages' ? 'Page' : 'Action')}</small>
            <Icon name="arrow-right" size={16}/>
          </div>
        </div>)}
      </div>
      {!active && <p role="status" className="find-empty">No matches. Try a shorter name or a page like Planner.</p>}
      <footer className="find-hints">
        <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>Enter</kbd> Open</span>
        <span><kbd>Esc</kbd> Close</span>
        {matches.length > 30 && <small>First 30 shown · Type to narrow</small>}
      </footer>
    </div>
  </dialog>
}
