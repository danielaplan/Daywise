import DockToggle from 'jiggicons-react/icons/toggle-left'
import type { ComponentRef } from 'react'
import DockHome from 'jiggicons-react/icons/home'
import DockBriefcase from 'jiggicons-react/icons/briefcase'
import DockCalendar from 'jiggicons-react/icons/calendar'
import DockFolder from 'jiggicons-react/icons/folder'
import DockCampfire from 'jiggicons-react/icons/campfire'
import DockClock from 'jiggicons-react/icons/clock'
import DockLightbulb from 'jiggicons-react/icons/lightbulb'
import dockLens from './assets/dock-lens.svg?inline'
import { WeatherStrip, WeatherCard, useWeather } from './components/LocalWeather'
import { createContext, useContext } from 'react'
import { SlidingGroup, TaskAction } from './components/TaskControls'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import Icon from './components/Icons'
import type { IconName } from './components/Icons'
import TaskEditor from './components/TaskEditor'
import { lazy, Suspense } from 'react'
import MyDayOverview from './components/MyDayOverview'

import {
  changeCompletion, createList, createTask, deleteList, deleteTask, loadWorkspace,
  moveToToday, readTask, renameList, saveTaskChanges,
} from './lib/daywiseApi'
import {
  WorkspaceSyncContext,
  useResumeRefresh,
  useWorkspaceClock,
} from './lib/workspaceSync'
import type { LeaveState } from './lib/workspaceSync'
import { ActionDialogProvider, useActionDialog } from './components/ActionDialog'
import { neon } from './lib/neon'
import { priorityLabels } from './types/daywise'
import type { DaywiseList, DaywiseTask, Priority, TaskDraft } from './types/daywise'
import { detectDeviceTimezone, dateInTimeZone, formatDate, sortTasks, taskToDraft, timeGreeting } from './types/daywise'
import DaywiseMark from './components/DaywiseMark'
import QuickFind from './components/QuickFind'
import { NotificationProvider } from './components/notifications/NotificationProvider'
import { useNotifications } from './components/notifications/context'
import ToastViewport from './components/notifications/ToastViewport'
import OverdueBanner from './components/notifications/OverdueBanner'
import { useOverdueSnooze } from './components/notifications/useOverdueSnooze'
import './App.css'
import LivingLandscape, { LandscapeMotionToggle } from './components/LivingLandscape'

type Route = 'myday' | 'tasks' | 'planner' | 'vault' | 'habits' | 'focus' | 'insights' | 'settings'
type TaskScope = 'all' | 'inbox' | `list:${string}`

const dockIcons = {
  myday: DockHome,
  tasks: DockBriefcase,
  planner: DockCalendar,
  vault: DockFolder,
  habits: DockCampfire,
  focus: DockClock,
  insights: DockLightbulb,
} as const

function SidebarTab({ page, selected, onSelect, children }: {
  page: Route
  selected: boolean
  onSelect: () => void
  children: ReactNode
}) {
  const Glyph = page === 'settings' ? DockToggle : dockIcons[page]
  const icon = useRef<ComponentRef<typeof Glyph>>(null)
  function play() {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) icon.current?.play()
  }
  return (
    <button type="button"
      className={`${page === 'settings' ? 'sidebar-settings' : ''}${selected ? ' active' : ''}`.trim()}
      aria-current={selected ? 'page' : undefined}
      onMouseEnter={play}
      onFocus={event => { if (event.currentTarget.matches(':focus-visible')) play() }}
      onClick={onSelect}>
      <Glyph ref={icon} size={20} variant={selected ? 'solid' : 'outline'} animate="none" aria-hidden="true" />
      {children}
    </button>
  )
}

const navigation: { route: keyof typeof dockIcons; label: string; icon: IconName; ready: boolean }[] = [
  { route: 'myday', label: 'My Day', icon: 'sun', ready: true },
  { route: 'tasks', label: 'Tasks', icon: 'check-square', ready: true },
  { route: 'planner', label: 'Planner', icon: 'calendar', ready: true },
  { route: 'vault', label: 'Vault', icon: 'folder', ready: true },
  { route: 'habits', label: 'Habits', icon: 'flame', ready: true },
  { route: 'focus', label: 'Focus', icon: 'timer', ready: true },
  { route: 'insights', label: 'Insights', icon: 'chart', ready: true },
]

function Badge({ children, kind = 'neutral' }: { children: ReactNode; kind?: string }) {
  return <span className={`badge badge-${kind}`}>{children}</span>
}

const CompletingTask = createContext<string | null>(null)

import type { TouchEvent } from 'react'
import { useAppearance } from './lib/appearance'
import { useCompactPortrait, usePhone } from './usePhone'

function useSwipeComplete() {
  const phone = usePhone()
  const gesture = useRef<{x:number; y:number; row:HTMLElement} | null>(null)
  function reset() {
    gesture.current?.row.removeAttribute('data-ready')
    gesture.current = null
  }
  return (task: DaywiseTask) => !phone || task.status !== 'open' ? {} : {
    onTouchStart(e: TouchEvent<HTMLElement>) {
      reset()
      const t = e.touches[0]
      if (e.touches.length === 1 && t.clientX > 28 && !(e.target as Element).closest('.task-checkbox,.table-actions,.task-card-actions,.row-menu,.row-tools')) {
        gesture.current = {x:t.clientX,y:t.clientY,row:e.currentTarget}
      }
    },
    onTouchMove(e: TouchEvent<HTMLElement>) {
      const g = gesture.current
      if (!g) return
      const t = e.touches[0]
      if (e.touches.length !== 1 || Math.abs(t.clientY-g.y)>24) return reset()
      g.row.toggleAttribute('data-ready', t.clientX-g.x > 88)
    },
    onTouchCancel:reset,
    onTouchEnd(e: TouchEvent<HTMLElement>) {
      const g = gesture.current
      const t = e.changedTouches[0]
      const ready = g?.row.hasAttribute('data-ready') && t.clientX-g.x > 88 && Math.abs(t.clientY-g.y)<=24
      reset()
      if (g && ready) {
        if (e.cancelable) e.preventDefault()
        g.row.querySelector<HTMLButtonElement>('.task-checkbox')?.click()
      }
    }
  }
}

function TaskCheckbox({ task, onComplete }: {
  task: DaywiseTask
  onComplete: (task: DaywiseTask) => void
}) {
  const pending = useContext(CompletingTask) === task.id
  const completed = task.status === 'completed'
  return (
    <button type="button" role="checkbox" aria-checked={completed || pending}
      aria-busy={pending} disabled={pending}
      className={`task-checkbox ${completed || pending ? 'is-checked' : ''}`}
      aria-label={`${completed ? 'Reopen' : 'Complete'} ${task.title}`}
      onClick={() => onComplete(task)}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3 8.5 6.3 12 13 4.5" pathLength="1" fill="none" stroke="currentColor"
          strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

function PriorityBadge({ priority }: { priority: Priority }) {
  return <Badge kind={priority}>{priorityLabels[priority]}</Badge>
}

function DateLabel({ date, today, danger }: { date: string | null; today: string; danger?: boolean }) {
  if (!date) return <span className="task-date-empty">Not set</span>
  const overdue = danger && date < today
  return <span className={overdue ? 'date-overdue' : date === today ? 'date-today' : ''}>{date === today ? 'Today' : formatDate(date)}</span>
}

function TaskCard({ task, listName, today, onOpen, onComplete, onMove, compact = false }: {
  task: DaywiseTask; listName: string; today: string; onOpen: (task: DaywiseTask) => void
  onComplete: (task: DaywiseTask) => void; onMove?: (task: DaywiseTask) => void; compact?: boolean
}) {
  const swipe = useSwipeComplete()
  return (
    <div {...swipe(task)} className={`task-card task-card-${task.priority} ${compact ? 'task-card-compact' : ''}`}>
      <TaskCheckbox task={task} onComplete={onComplete} />
      <button type="button" className="task-card-main" onClick={() => onOpen(task)}>
        <div className={`task-card-name ${task.status === 'completed' ? 'done-text' : ''}`}>{task.title}</div>
        <div className="task-card-meta">
          <PriorityBadge priority={task.priority} />
          {listName && <span><Icon name="folder" size={13} />{listName}</span>}
          {task.planned_date && task.planned_date !== today && <span><Icon name="calendar" size={13} />Planned {formatDate(task.planned_date)}</span>}
          {task.due_date && <span className={task.status === 'open' && task.due_date < today ? 'date-overdue' : ''}><Icon name="clock" size={13} />Due {task.due_date === today ? 'today' : formatDate(task.due_date)}</span>}
        </div>
        {!compact && task.description && <div className="task-card-desc">{task.description}</div>}
      </button>
      <div className="task-card-actions">
        {onMove && task.status === 'open' && task.planned_date !== today && (
          <button className="btn btn-small btn-secondary" type="button" onClick={() => onMove(task)}>Move to today</button>
        )}
        <button className="icon-button" type="button" title="Edit task" aria-label={`Edit ${task.title}`} onClick={() => onOpen(task)}><Icon name="chevron-right" /></button>
      </div>
    </div>
  )
}

function EmptyState({ icon, title, subtitle, action }: { icon: IconName; title: string; subtitle: string; action?: ReactNode }) {
  return <div className="empty-state"><div className="empty-symbol"><Icon name={icon} size={24} /></div><h2>{title}</h2><p>{subtitle}</p>{action}</div>
}

function TodayStack({ children }: { children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ above: 0, below: 0 })

  useLayoutEffect(() => {
    const panel = list.current!
    const portrait = window.matchMedia('(orientation: portrait) and (max-width: 1024px)')
    // Wrapped titles change row heights. Keep the first three complete rows visible.
    function measure() {
      const third = panel.children[2]
      if (portrait.matches && third) {
        const height = third.getBoundingClientRect().bottom - panel.children[0].getBoundingClientRect().top
        panel.style.setProperty('--today-stack-height', Math.ceil(height) + 'px')
      } else {
        panel.style.removeProperty('--today-stack-height')
      }
      update()
    }
    function update() {
      const bounds = panel.getBoundingClientRect()
      let above = 0
      let below = 0
      for (const row of panel.children) {
        const rect = row.getBoundingClientRect()
        if (rect.top < bounds.top - 1) above++
        if (rect.bottom > bounds.bottom + 1) below++
      }
      setPosition(prev => prev.above === above && prev.below === below ? prev : { above, below })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(panel)
    for (const row of panel.children) observer.observe(row)
    panel.addEventListener('scroll', update, { passive: true })
    portrait.addEventListener('change', measure)
    measure()
    return () => {
      portrait.removeEventListener('change', measure)
      panel.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [children])

  const { above, below } = position
  const overflow = above + below > 0
  return <>
    <div className="daily-plan-items" id="today-stack" ref={list}
      role="region" aria-label="Today’s open tasks" tabIndex={overflow ? 0 : undefined}>
      {children}
    </div>
    {overflow && <button type="button" className="today-scroll" aria-controls="today-stack"
      onClick={() => {
        const panel = list.current!
        const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
        if (below) panel.scrollBy({ top: panel.clientHeight, behavior })
        else panel.scrollTo({ top: 0, behavior })
      }}>
      {below ? `${below} more ${below === 1 ? 'task' : 'tasks'} below` : 'Back to first task'}
      <Icon name="chevron-down" size={16} style={{ transform: below ? undefined : 'rotate(180deg)' }} />
    </button>}
  </>
}

function PageUnavailable() {
  return <p role="alert">This page couldn’t load. Check your connection and refresh Daywise.</p>
}
const unavailable = () => ({ default: PageUnavailable })
const PlannerPage = lazy(() => import('./components/PlannerPage').catch(unavailable))
const VaultPage = lazy(() => import('./components/VaultPage').catch(unavailable))
const FocusPage = lazy(() => import('./components/FocusPage').catch(unavailable))
const InsightsPage = lazy(() => import('./components/InsightsPage').catch(unavailable))
const HabitsPage = lazy(() => import('./components/HabitsPage').catch(unavailable))
const SettingsPage = lazy(() => import('./components/SettingsPage').catch(unavailable))

function MyDayPage({
  userId,
  tasks,
  lists,
  timezone,
  userName,
  onOpen,
  onComplete,
  onMove,
  onTasks,
  onHabits,
  onTool,
  onFocus,
  reminder,
}: {
  userId: string;
  reminder: ReactNode;
  tasks: DaywiseTask[];
  lists: DaywiseList[];
  timezone: string;
  userName: string;

  onOpen: (t: DaywiseTask) => void;
  onComplete: (t: DaywiseTask) => void;
  onMove: (t: DaywiseTask) => void;

  onTasks: () => void;
  onTool: (route: Route) => void;
  onHabits: () => void;
  onFocus: () => void;
}) {
  const weather = useWeather(userId)
  const sceneWeather = weather.animateWeather ? weather.reading : null
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer: number
    function tick() {
      window.clearTimeout(timer)
      const current = new Date()
      setNow(current)
      timer = window.setTimeout(tick, 60_000 - current.getTime() % 60_000)
    }
    timer = window.setTimeout(tick, 60_000 - Date.now() % 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])

  const today = dateInTimeZone(timezone, now)
  const openTasks = tasks.filter(t => t.status === 'open')
  const todayOpen = sortTasks(openTasks.filter(t => t.planned_date === today))
  const overdue = sortTasks(openTasks.filter(t => t.due_date && t.due_date < today))
  const unfinished = sortTasks(openTasks.filter(t => t.planned_date && t.planned_date < today))
  const doneToday = tasks.filter(t => t.status === 'completed' && t.completed_at && dateInTimeZone(timezone, new Date(t.completed_at)) === today)
  const totalToday = todayOpen.length + doneToday.length
  const planComplete = todayOpen.length === 0 && doneToday.length > 0
  const percent = totalToday ? Math.round((doneToday.length / totalToday) * 100) : 0
  const [filter, setFilter] = useState<'upcoming' | 'later' | 'done'>('later')
  const phone = usePhone()
  const { appearance } = useAppearance()
  const [noteCount, setNoteCount] = useState<number | null>(null)
  useEffect(() => {
    if (!phone) return
    let current = true
    void neon.from('vault_notes').select('id', { count: 'exact', head: true })
      .then(({ count }) => { if (current) setNoteCount(count ?? null) })
    return () => { current = false }
  }, [phone, userId])
  const agendaTitle = useRef<HTMLHeadingElement>(null)
  const upcoming = openTasks.filter(t => t.planned_date && t.planned_date > today && (!t.due_date || t.due_date >= today))
    .sort((a, b) => (a.planned_date ?? '').localeCompare(b.planned_date ?? ''))
  const names = Object.fromEntries(lists.map(list => [list.id, list.name]))
  const firstName = userName.trim().split(/\s+/)[0] || 'there'
  const date = new Intl.DateTimeFormat('en-US', { ...(phone ? { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' } as const : { dateStyle: 'full' } as const), timeZone: timezone }).format(now)
  const carry = unfinished.filter(t => !t.due_date || t.due_date >= today)
  const pastDue = overdue.filter(t => t.planned_date !== today)
  const reviewCount = carry.length + pastDue.length
  const catchUpSummary = [
    !reminder && pastDue.length > 0 && `${pastDue.length} overdue`,
    carry.length > 0 && `${carry.length} unfinished from earlier`,
  ].filter(Boolean).join(' · ')
  const tabs = [
    { id: 'later', title: 'Catch up', count: reviewCount },
    { id: 'done', title: 'Completed', count: doneToday.length },
    { id: 'upcoming', title: 'Upcoming', count: upcoming.length },
  ] as const
  function cards(items: DaywiseTask[]) {
    return items.map(t => <TaskCard key={t.id} task={t} listName={names[t.list_id ?? ''] ?? ''}
      today={today} onOpen={onOpen} onComplete={onComplete} onMove={onMove} compact/>)
  }
  return <div className="page-stack day-page">
    <section data-open-tasks={planComplete ? undefined : Math.min(todayOpen.length, 3)} className={`day-hero daily-banner${planComplete ? ' plan-complete' : ''}`}>
      <LivingLandscape timezone={timezone} weather={sceneWeather?.sky} atmosphere={sceneWeather?.atmosphere} wind={sceneWeather?.wind} cover={sceneWeather?.cover} />
      <div className="daily-banner-top">
        <p className="day-date"><Icon name="calendar" size={16}/>{date}</p>
      </div>
      <h1>{timeGreeting(timezone, now)}, {firstName}.</h1>
      {phone && weather.visible && weather.reading && !weather.status &&
        <small className="day-conditions">
          {[weather.reading.feelsLike != null && `Feels ${weather.reading.feelsLike}°`,
            weather.reading.days[0] && `H ${weather.reading.days[0].high}° · L ${weather.reading.days[0].low}°`,
            `Humidity ${weather.reading.humidity}%`].filter(Boolean).join(' · ')}
        </small>}
      <div className="daily-plan">
        {planComplete ? (
          <div className="plan-finished" role="status" aria-atomic="true">
            <span className="plan-finished-icon" aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                <path d="M4 12.5 9.5 18 20 6" pathLength="1" stroke="currentColor"
                  strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <div className="plan-finished-details">
              <h2>Today’s plan is complete</h2>
              <p>{doneToday.length} of {totalToday} done · 100%</p>
            </div>
          </div>
        ) : (
          <>
            {totalToday > 0 && <div className="daily-plan-heading">
              <h2>Today’s tasks</h2>
              <div className="day-progress">
                <b>{doneToday.length} of {totalToday} done · {percent}%</b>
                <div className="day-meter" role="progressbar" aria-label="Today’s task progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                  <div style={{ width: percent + '%' }} />
                </div>
              </div>
            </div>}
            {reminder}
            {todayOpen.length ? <TodayStack>{cards(todayOpen)}</TodayStack> :
              <div className="day-start" role="status">
                <span className="day-start-icon"><Icon name="calendar" size={19}/></span>
                <h2>No tasks planned for today</h2>
              </div>}
          </>
        )}
        {planComplete && reminder}
        {catchUpSummary && (planComplete || !reminder) && (
          <button type="button" className="catch-up" onClick={() => {
            setFilter('later')
            agendaTitle.current?.focus()
          }}>
            <Icon name="clock" size={17}/>
            {catchUpSummary}
            <span>Catch up</span>
            <Icon name="chevron-right" size={16}/>
          </button>
        )}
      </div>
      {weather.visible && <WeatherCard weather={weather} />}
    </section>
    {phone && <nav className="day-tools" aria-label="Workspace tools">
      {(['vault','insights','settings'] as const).map(page =>
        <button key={page} onClick={() => onTool(page)}>
          <Icon outline name={page === 'vault' ? 'folder' : page === 'insights' ? 'chart' : 'settings'} size={19}/>
          <strong>{page[0].toUpperCase() + page.slice(1)}</strong>
          <small>{page === 'vault' ? (noteCount == null ? 'Notes' : `${noteCount} ${noteCount === 1 ? 'note' : 'notes'}`)
            : page === 'insights' ? `${doneToday.length} done today`
            : `${appearance[0].toUpperCase() + appearance.slice(1)} · ${timezone.split('/').pop()?.replaceAll('_', ' ')}`}</small>
        </button>)}
    </nav>}
    <div className="dashboard-grid">
      {weather.visible && <WeatherStrip weather={weather} />}
      <section className="agenda">
        <div className="agenda-heading"><h2 ref={agendaTitle} tabIndex={-1}>My tasks &amp; catch up</h2>
          <button className="text-link" onClick={onTasks}>All tasks <Icon name="arrow-right" size={16}/></button>
        </div>
        <SlidingGroup className="agenda-tabs" label="Show tasks">
          {tabs.map(tab => <button type="button" key={tab.id} aria-pressed={filter === tab.id} onClick={() => setFilter(tab.id)}>
            {tab.title} <span>{tab.count}</span></button>)}
        </SlidingGroup>
        {filter === 'upcoming' && (upcoming.length ? cards(upcoming) : <EmptyState icon="calendar" title="No upcoming plans" subtitle="Tasks planned for future dates will appear here."/>)}
        {filter === 'later' && <>
          {pastDue.length > 0 && <><h3>Overdue</h3>{cards(pastDue)}</>}
          {carry.length > 0 && <><h3>Unfinished plans</h3>{cards(carry)}</>}
          {!reviewCount && <EmptyState icon="check" title="Nothing to catch up on" subtitle="Earlier plans and overdue tasks will appear here."/>}
        </>}
        {filter === 'done' && (doneToday.length ? cards(doneToday) : <EmptyState icon="check-square" title="No completed tasks yet" subtitle="Tasks you finish today will appear here."/>)}
      </section>
      <MyDayOverview timezone={timezone} onHabits={onHabits} onFocus={onFocus} />
    </div>
  </div>
}

// Reserve the last visible spot for the current choice when the row is collapsed.
function compactChoices<T>(choices: T[], active: number) {
  return active < 3 ? choices.slice(0, 3) : [...choices.slice(0, 2), choices[active]]
}

function TasksPage({ tasks, lists, timezone, scope, onScope, search, onSearch, onOpen, onComplete, onMove, onCreateList, onRenameList, onDeleteList, reviewOverdue, onReviewApplied }: {
  reviewOverdue: boolean; onReviewApplied: () => void
  tasks: DaywiseTask[]; lists: DaywiseList[]; timezone: string; scope: TaskScope; onScope: (s: TaskScope) => void
  search: string; onSearch: (s: string) => void; onOpen: (t: DaywiseTask) => void
  onComplete: (t: DaywiseTask) => void; onMove: (t: DaywiseTask) => void
  onCreateList: () => void; onRenameList: (list: DaywiseList) => void; onDeleteList: (list: DaywiseList) => void
}) {
  const [layout, setLayout] = useState<'cards' | 'table'>('cards')
  const [view, setView] = useState<'open' | 'catchup' | 'today' | 'upcoming' | 'completed'>('open')
  const taskSearch = useRef<HTMLInputElement>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [priority, setPriority] = useState<'all' | Priority>('all')
  const [due, setDue] = useState<'any' | 'today' | 'overdue' | 'upcoming' | 'none'>('any')
  useEffect(() => {
    if (!reviewOverdue) return
    setView('open')
    setPriority('all')
    setDue('overdue')
    onReviewApplied()
  }, [reviewOverdue, onReviewApplied])
  const today = dateInTimeZone(timezone)
  const names = Object.fromEntries(lists.map(list => [list.id, list.name]))
  const label = scope === 'all' ? 'All lists' : scope === 'inbox' ? 'Inbox' : (lists.find(l => `list:${l.id}` === scope)?.name ?? 'Task list')
  const colors = Object.fromEntries(lists.map((list,i) => [list.id, ['#d98653','#71998e','#9f91bf'][i % 3]]))
  const matches = (t: DaywiseTask, key: typeof view) => {
    if (key === 'completed') return t.status === 'completed'
    if (t.status !== 'open') return false
    const overdue = !!t.due_date && t.due_date < today
    if (key === 'today') return t.planned_date === today
    if (key === 'catchup') return t.planned_date !== today && (overdue || (!!t.planned_date && t.planned_date < today))
    if (key === 'upcoming') return !!t.planned_date && t.planned_date > today && !overdue
    return true
  }
  const candidates = tasks.filter(t => {
    if (scope === 'inbox' && t.list_id !== null) return false
    if (scope.startsWith('list:') && t.list_id !== scope.slice(5)) return false
    if (priority !== 'all' && t.priority !== priority) return false
    if (due === 'today' && t.due_date !== today) return false
    if (due === 'overdue' && !(t.due_date && t.due_date < today)) return false
    if (due === 'upcoming' && !(t.due_date && t.due_date > today)) return false
    if (due === 'none' && t.due_date !== null) return false
    const query = search.trim().toLocaleLowerCase()
    return !query || `${t.title} ${t.description ?? ''} ${names[t.list_id ?? ''] ?? ''}`.toLocaleLowerCase().includes(query)
  })
  const filtered = sortTasks(candidates.filter(t => matches(t,view)))
  const views = (['open','catchup','today','upcoming','completed'] as const).map(key => ({
    key, name: {open:'Open',catchup:'Catch up',today:'Today',upcoming:'Upcoming',completed:'Completed'}[key],
    count: candidates.filter(t => matches(t,key)).length,
  }))
  const activeCount = tasks.filter(t => t.status === 'open').length
  const overdueCount = tasks.filter(t => t.status === 'open' && t.due_date && t.due_date < today).length
  const dueLabels = { any: 'Any due date', overdue: 'Overdue', today: 'Due today', upcoming: 'Upcoming', none: 'No due date' }
  const activeFilters = [
    priority !== 'all' && `${priorityLabels[priority]} priority`,
    due !== 'any' && dueLabels[due],
  ].filter(Boolean)
  const hasFilters = Boolean(search.trim()) || activeFilters.length > 0

  const filterToggle = useRef<HTMLButtonElement>(null)

  function clearFilters() {
    setPriority('all')
    setDue('any')
    filterToggle.current?.focus()
  }
  const swipe = useSwipeComplete()
  const phone = usePhone()
  const compact = useCompactPortrait() && phone
  const [moreViews, setMoreViews] = useState(false)
  const [moreLists, setMoreLists] = useState(false)
  const [actionsFor, setActionsFor] = useState<string | null>(null)
  const selectedList = scope.startsWith('list:') ? lists.find(l => l.id === scope.slice(5)) : null

  const scopes: { value: TaskScope; name: string }[] = [
    { value: 'all', name: 'All lists' },
    { value: 'inbox', name: 'Inbox' },

    ...lists.map(list => ({ value: `list:${list.id}` as const, name: list.name })),
  ]
  const visibleViews = compact && !moreViews
    ? compactChoices(views, views.findIndex(v => v.key === view)) : views
  const collapsibleLists = compact && scopes.length > 3
  const visibleLists = collapsibleLists && !moreLists
    ? compactChoices(scopes, scopes.findIndex(s => s.value === scope)) : scopes

  return <div className="page-stack tasks-page">
    <header className="task-overview">
      <div><h1>My tasks</h1>
        <p>{activeCount} open · {tasks.filter(t => matches(t,'today')).length} planned for today</p>
      </div>
      {!phone && <div className="task-overview-actions">
        <button className="task-overdue" aria-pressed={due === 'overdue'} onClick={() => {
          setView('open')
          if (due !== 'overdue') { onScope('all'); onSearch(''); setPriority('all') }
          setDue(due === 'overdue' ? 'any' : 'overdue')
        }}><Icon name="clock" size={16}/>{overdueCount} overdue</button>
        <SlidingGroup className="agenda-tabs task-layout" label="Task layout">
          <button aria-pressed={layout === 'cards'} onClick={() => setLayout('cards')}>Cards</button>
          <button aria-pressed={layout === 'table'} onClick={() => setLayout('table')}>Table</button>
        </SlidingGroup>
      </div>}
    </header>
    <div className={phone ? "task-controls task-controls-phone" : "task-controls"}>
      <div className="task-views" role="group" aria-label="Task view">
        {visibleViews.map(v => <button key={v.key} aria-pressed={view === v.key} onClick={() => setView(v.key)}>
          {v.name} <span>{v.count}</span>
        </button>)}
        {compact && <button type="button" className="task-more" aria-expanded={moreViews}
          aria-label={moreViews ? 'Show fewer task views' : 'More task views'} onClick={() => setMoreViews(!moreViews)}>
          {moreViews ? 'Less' : 'More'} <Icon name="chevron-down" size={14}/>
        </button>}
      </div>
      <div className="toolbar-search">
        <Icon name="search" size={18}/>
        <input ref={taskSearch} value={search} onChange={e => onSearch(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" />
        {search && <button type="button" className="icon-button" aria-label="Clear search"
          onClick={() => { onSearch(''); taskSearch.current?.focus() }}>
          <Icon name="x" size={16}/>
        </button>}
      </div>
      <button ref={filterToggle} type="button" className="btn btn-secondary task-filter-toggle"
        aria-expanded={filtersOpen} aria-controls="task-filters"
        onClick={() => setFiltersOpen(open => !open)}>
        <Icon name="filter" size={16} /> Filters{activeFilters.length > 0 && ` (${activeFilters.length})`}
      </button>
    </div>
    <div className="task-collections" role="group" aria-label="Task lists">
      {visibleLists.map(({value,name}) => <button key={value} aria-pressed={scope === value} onClick={() => onScope(value)}>
        {value !== 'all' && <i style={{backgroundColor:colors[value.slice(5)] ?? '#71839a'}}/>}
        {name}
      </button>)}
      {(!collapsibleLists || moreLists) && <button onClick={onCreateList}><Icon name="plus" size={15}/>New list</button>}
      {collapsibleLists && <button type="button" className="task-more" aria-expanded={moreLists}
        aria-label={moreLists ? 'Show fewer lists' : 'More lists'} onClick={() => setMoreLists(!moreLists)}>
        {moreLists ? 'Less' : 'More'} <Icon name="chevron-down" size={14}/>
      </button>}
    </div>
    {activeFilters.length > 0 && !filtersOpen && (
      <div className="task-filter-summary">
        <span>{activeFilters.join(' · ')}</span>
        {filtered.length > 0 && <button type="button" className="text-link" onClick={clearFilters}>Clear filters</button>}
      </div>
    )}
    {selectedList && <details className="task-list-options">
      <summary>Manage list</summary>
      <div className="list-actions">
        <strong>{selectedList.name}</strong>
        <button className="btn btn-secondary" onClick={() => onRenameList(selectedList)}><Icon name="edit" size={14}/> Rename list</button>
        <button className="btn btn-danger-ghost" onClick={() => onDeleteList(selectedList)}><Icon name="trash" size={14}/> Delete list</button>
      </div>
    </details>}
    <div id="task-filters" className="tasks-toolbar" hidden={!filtersOpen}>
      <label className="toolbar-select"><Icon name="filter" size={17}/><select value={priority} onChange={e => setPriority(e.target.value as typeof priority)} aria-label="Filter priority"><option value="all">All priorities</option><option value="high">High priority</option><option value="medium">Medium priority</option><option value="low">Low priority</option></select></label>
      <label className="toolbar-select"><Icon name="calendar" size={17}/><select value={due} onChange={e => setDue(e.target.value as typeof due)} aria-label="Filter due date">{Object.entries(dueLabels).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
      {activeFilters.length > 0 && filtered.length > 0 && <button type="button" className="text-link" onClick={clearFilters}>Clear filters</button>}
      <div className="sort-hint">Highest priority first, then due date</div>
    </div>
    {filtered.length && !phone && layout === 'cards' ? (
      <section className="task-deck" aria-label={label}>
        {filtered.map(task => <div className="task-entry" key={task.id}
          style={{borderInlineStartColor:colors[task.list_id ?? ''] ?? '#71839a'}}>
          <TaskCard task={task} listName={names[task.list_id ?? ''] ?? 'Inbox'} today={today}
            onOpen={onOpen} onComplete={onComplete} onMove={onMove}/>
        </div>)}
      </section>
    ) : filtered.length ? <section className="task-table" aria-label={label}>
      <div className="task-table-header"><span>Task details</span><span>List</span><span>Priority</span><span>Planned</span><span>Due date</span><span>Actions</span></div>
      {filtered.map(task => <div {...swipe(task)} style={phone ? {borderInlineStartColor:colors[task.list_id ?? ""] ?? "#7c8594"} : undefined} className={`task-table-row priority-line-${task.priority}`} key={task.id}>
        <div className="task-name-cell"><TaskCheckbox task={task} onComplete={onComplete} /><button className={`task-name-button ${task.status === 'completed' ? 'done-text' : ''}`} onClick={() => onOpen(task)}>{task.title}{task.description && <small>{task.description}</small>}</button></div>
        {phone ? <>
          <button type="button" className="row-menu" aria-label={`Actions for ${task.title}`} aria-expanded={actionsFor === task.id}
            onClick={() => setActionsFor(actionsFor === task.id ? null : task.id)}>•••</button>
          <div className="row-summary">
            <PriorityBadge priority={task.priority}/>
            <span>{names[task.list_id ?? ''] ?? 'Inbox'}</span>
            {task.status === 'open' && task.planned_date !== today &&
              <button className="quick-plan" onClick={() => onMove(task)}>Move to today</button>}
            {task.due_date ? <span>Due <DateLabel date={task.due_date} today={today} danger={task.status === 'open'}/></span>
              : task.planned_date ? <span>Planned <DateLabel date={task.planned_date} today={today}/></span>
              : null}
          </div>
          {actionsFor === task.id && <div className="row-tools">
            <span>{names[task.list_id ?? ''] ?? 'Inbox'}{task.planned_date && task.due_date && <> · Planned <DateLabel date={task.planned_date} today={today}/></>}</span>
            <button type="button" onClick={() => onOpen(task)}>Edit task</button>
            {task.status === 'open' && task.planned_date !== today && <button type="button" onClick={() => {setActionsFor(null); onMove(task)}}>Move to today</button>}
          </div>}
        </> : <>
        <div className="table-list-name"><Icon name="folder" size={14}/>{names[task.list_id ?? ''] ?? 'Inbox'}</div>
        <div><PriorityBadge priority={task.priority}/></div><div className="table-date"><span className="task-date-label">Planned </span><DateLabel date={task.planned_date} today={today}/></div><div className="table-date"><span className="task-date-label">Due </span><DateLabel date={task.due_date} today={today} danger={task.status === 'open'}/></div>
        <div className="table-actions">
          <TaskAction label="Edit task" name={`Edit ${task.title}`} onClick={() => onOpen(task)}>
            <Icon name="edit" size={17}/>
          </TaskAction>
          {task.status === 'open' && task.planned_date !== today && (
            <TaskAction label="Move to today" name={`Move ${task.title} to today`} onClick={() => onMove(task)}>
              <Icon name="calendar" size={17}/>
            </TaskAction>
          )}
        </div>
        </>}
      </div>)}</section> : (
        <EmptyState icon="inbox" title="No tasks found"
          subtitle={hasFilters ? 'Try changing your search or filters.' : 'There are no tasks in this view yet.'}
          action={hasFilters && (
            <button type="button" className="btn btn-secondary" onClick={() => {
              onSearch('')
              setView('open')
              setPriority('all')
              setDue('any')
              taskSearch.current?.focus()
            }}>Reset view</button>
          )} />
      )}
    <div className="table-footer"><span>Showing {filtered.length} task{filtered.length === 1 ? '' : 's'} · {label}</span></div>
  </div>
}

function Workspace({
  name,
  userId,
  onSignOut,
  authBusy,
  authError,
}: {
  name: string;
  userId: string;
  onSignOut: () => Promise<void>;
  authBusy: boolean;
  authError: string;
}) {
  const { confirm, listName } = useActionDialog()
  const { notify, dismissKey } = useNotifications()
  const [reviewOverdue, setReviewOverdue] = useState(false)
  const finishReview = useCallback(() => setReviewOverdue(false), [])
  const [route, setRoute] = useState<Route>('myday')
  const [scope, setScope] = useState<TaskScope>('all')
  const [search, setSearch] = useState('')
  const [tasks, setTasks] = useState<DaywiseTask[]>([])
  const [lists, setLists] = useState<DaywiseList[]>([])
  const [timezone, setTimezone] = useState('UTC')
  const [weekStartsOn, setWeekStartsOn] = useState(1)
  const [newPlannedDate, setNewPlannedDate] = useState('')
  const [hasSettings, setHasSettings] = useState(true)
  const [loading, setLoading] = useState(true)
  const [completingId, setCompletingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editor, setEditor] = useState<DaywiseTask | 'new' | null>(null)
  const [mobileMenu, setMobileMenu] = useState(false)
  const [syncError, setSyncError] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [workspaceReady, setWorkspaceReady] = useState(false)
  const [remoteRefreshPending, setRemoteRefreshPending] = useState(false)
  const [guardActive, setGuardActive] = useState(false)

  const guards = useRef(new Map<symbol, LeaveState>())
  const mutationLock = useRef(false)
  // Only pace manual clicks. Never delay synchronization or draft recovery.
  const [manualRefreshCooling, setManualRefreshCooling] = useState(false)
  useEffect(() => {
    if (!manualRefreshCooling) return
    const timer = window.setTimeout(() => setManualRefreshCooling(false), 1500)
    return () => window.clearTimeout(timer)
  }, [manualRefreshCooling])
  const backgroundLock = useRef(false)
  const refreshGeneration = useRef(0)
  const preferenceGeneration = useRef(0)
  const workspaceChannel = useRef<BroadcastChannel | null>(null)

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return

    const channel = new BroadcastChannel(`daywise-workspace:${userId}`)
    workspaceChannel.current = channel
    channel.onmessage = () => setRemoteRefreshPending(true)

    return () => {
      workspaceChannel.current = null
      channel.close()
    }
  }, [userId])

  useWorkspaceClock()

  const isProtected = useCallback(
    () =>
      [...guards.current.values()].some(
        state => state.dirty || state.busy,
      ),
    [],
  )

  // Child drafts can become clean without changing any other workspace state.
  const registerGuard = useCallback(
    (key: symbol, state: LeaveState) => {
      guards.current.set(key, state)
      setGuardActive(isProtected())

      return () => {
        guards.current.delete(key)
        setGuardActive(isProtected())
      }
    },
    [isProtected],
  )

  const guardContext = useMemo(
    () => ({
      register: registerGuard,
      isProtected,
    }),
    [registerGuard, isProtected],
  )

  const menuOpener = useRef<HTMLButtonElement | null>(null)

  function openMobileMenu(event: React.MouseEvent<HTMLButtonElement>) {
    menuOpener.current = event.currentTarget
    setMobileMenu(true)
  }

  useLayoutEffect(() => {
    const desktop = window.matchMedia('(min-width: 1200px)')
    const sidebar = document.getElementById('workspace-sidebar')
    const currentPage = sidebar?.querySelector<HTMLButtonElement>('[aria-current="page"]')

    if (!mobileMenu) {
      // Restore focus after React removes inert from the workspace.
      if (menuOpener.current) {
        const target = desktop.matches ? currentPage : menuOpener.current
        target?.focus({ preventScroll: true })
        menuOpener.current = null
      }
      return
    }

    if (desktop.matches || !sidebar) {
      setMobileMenu(false)
      return
    }

    const initialFocus = currentPage ?? sidebar.querySelector<HTMLButtonElement>('.sidebar-close')
    initialFocus?.focus()

    function handleKey(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return

      if (event.key === 'Escape') {
        event.preventDefault()
        setMobileMenu(false)
      } else if (event.key === 'Tab') {
        const buttons = sidebar?.querySelectorAll<HTMLButtonElement>('button:enabled')
        if (!buttons?.length) return
        const first = buttons[0]
        const last = buttons[buttons.length - 1]
        if (!sidebar?.contains(document.activeElement) ||
            document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault()
          const next = event.shiftKey ? last : first
          next.focus()
        }
      }
    }

    function handleResize() {
      if (desktop.matches) setMobileMenu(false)
    }

    window.addEventListener('keydown', handleKey)
    desktop.addEventListener('change', handleResize)
    return () => {
      window.removeEventListener('keydown', handleKey)
      desktop.removeEventListener('change', handleResize)
    }
  }, [mobileMenu])

  const applyPreferences = useCallback(
    (
      settings: {
        timezone: string;
        week_starts_on: number;
      } | null
    ) => {
      preferenceGeneration.current++
      setTimezone(settings?.timezone ?? detectDeviceTimezone() ?? 'UTC')
      setWeekStartsOn(Number(settings?.week_starts_on ?? 1))
      setHasSettings(Boolean(settings))
    },
    [],
  )

  const refresh = useCallback(async () => {
    const request = ++refreshGeneration.current
    const preferencesAtStart = preferenceGeneration.current

    try {
      const data = await loadWorkspace(() => request === refreshGeneration.current && preferencesAtStart === preferenceGeneration.current)

      if (request !== refreshGeneration.current) return false

      setTasks(data.tasks)
      setLists(data.lists)

      if (preferencesAtStart === preferenceGeneration.current) {
        setTimezone(data.timezone)
        setWeekStartsOn(data.weekStartsOn)
        setHasSettings(data.hasSettings)
      }

      setWorkspaceReady(true)
      return true
    } catch (caught) {
      if (request !== refreshGeneration.current) return false

      setWorkspaceReady(false)
      throw caught
    }
  }, [])

  useEffect(() => {
    let active = true
    void refresh()
      .catch(caught => {
        if (!active) return
        setSyncError(
          caught instanceof Error
            ? caught.message
            : 'Unable to load Daywise.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
      refreshGeneration.current++
    }
  }, [userId, refresh])

  const refreshWorkspace = useCallback(async () => {
    if (
      loading ||
      busy ||
      authBusy ||
      editor ||
      mutationLock.current ||
      backgroundLock.current ||
      isProtected()
    ) {
      return
    }

    backgroundLock.current = true
    setRemoteRefreshPending(false)
    setSyncing(true)

    try {
      if (await refresh()) {
        setSyncError('')
      }
    } catch (caught) {
      setSyncError(
        'Unable to refresh workspace. Previously loaded records may be outdated. ' +
        (caught instanceof Error ? caught.message : ''),
      )
    } finally {
      backgroundLock.current = false
      setSyncing(false)
    }
  }, [loading, busy, authBusy, editor, isProtected, refresh])

  // The notification can arrive while an editor or a refresh is active.
  // Retry when the existing workspace guards allow the refresh to proceed.
  useEffect(() => {
    if (remoteRefreshPending && !syncing && !guardActive) {
      void refreshWorkspace()
    }
  }, [remoteRefreshPending, syncing, guardActive, refreshWorkspace])

  useResumeRefresh(() => {
    void refreshWorkspace()
  })

  const previousRoute = useRef(route)

  useEffect(() => {
    const changed = previousRoute.current !== route
    previousRoute.current = route

    if (
      changed &&
      (route === 'myday' || route === 'tasks' || route === 'planner')
    ) {
      void refreshWorkspace()
    }
  }, [route, refreshWorkspace])

  async function canLeave(action: string) {
    const states = [...guards.current.values()]

    if (
      authBusy ||
      busy ||
      mutationLock.current ||
      states.some(state => state.busy)
    ) {
      warn('Please finish the current operation first.')
      return false
    }

    const drafts = states.filter(state => state.dirty)

    if (drafts.length > 0) {
      const names = drafts.map(state => state.label).join(', ')
      return confirm({
        title: 'Discard unsaved changes?',
        message: `Your edits to ${names} will be lost if you ${action}.`,
        icon: 'alert', cancel: 'Keep editing', destructive: true,
        action: action === 'sign out' ? 'Discard and sign out' : 'Discard changes',
      })
    }

    return true
  }

  async function requestSignOut() {
    const hasDraft = [...guards.current.values()].some(state => state.dirty)

    if (!await canLeave('sign out')) return

    if (!hasDraft && !await confirm({
      title: 'Sign out of Daywise?', message: 'Your saved work will be here when you sign back in.',
      action: 'Sign out', icon: 'log-out',
    })) return

    await onSignOut()
  }

  async function refreshAfterWrite() {
    workspaceChannel.current?.postMessage('refresh')
    try {
      if (await refresh()) {
        setSyncError('')
      }
    } catch {
      setSyncError(
        'Your change was accepted, but the workspace could not be refreshed. ' +
        'Reconnect and use Refresh tasks & preferences before continuing.',
      )
    }
  }

  function warn(message: string) {
    notify({ kind: 'warning', message, key: 'guard' })
  }

  // Resolves to true only after the server has confirmed the write.
  async function mutate(action: () => Promise<void>, onFailure?: (message: string) => Promise<void> | void) {
    if (mutationLock.current) return false

    if (!workspaceReady) {
      warn('Refresh the workspace before making changes.')
      return false
    }

    mutationLock.current = true
    setBusy(true)

    try {
      await action()
      await refreshAfterWrite()
      return true
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : 'Something went wrong.'

      try {
        if (await refresh()) {
          setSyncError('')
        }
      } catch {
        setSyncError('Unable to refresh workspace.')
      }

      if (onFailure) await onFailure(message)
      else notify({ kind: 'error', message: message + ' Check the latest records before retrying.' })
      return false
    } finally {
      setCompletingId(null)
      mutationLock.current = false
      setBusy(false)
    }
  }

  type TaskWrite = {
    task: DaywiseTask
    /** Returns false if nothing needed to be sent. */
    write: (task: DaywiseTask) => Promise<{ sent: boolean; version: number | null }>
    success: string
    /** Builds the reverse write from the confirmed new version. */
    undo?: (version: number) => TaskWrite
  }

  async function runTaskWrite(operation: TaskWrite) {
    const { task, write, success, undo } = operation
    const key = `task:${task.id}`
    let result: { sent: boolean; version: number | null } = { sent: false, version: null }

    const confirmed = await mutate(
      async () => { result = await write(task) },
      async message => {
        // Retry only if the server still holds the exact version we started from.
        // The write also checks that version, so it cannot be applied twice.
        let unchanged = false
        try {
          unchanged = (await readTask(task.id))?.version === task.version
        } catch {
          // Unknown state: do not offer a retry.
        }
        notify({
          kind: 'error',
          key,
          message: `Couldn’t confirm the change to “${task.title}”. ${message}` +
            (unchanged ? '' : ' Check the latest records before trying again.'),
          action: unchanged ? { label: 'Retry', run: () => void writeRef.current(operation) } : undefined,
        })
      },
    )

    if (!confirmed || !result.sent) return
    const version = result.version
    notify({
      kind: 'success',
      key,
      message: success,
      action: undo && version !== null
        ? { label: 'Undo', run: () => void writeRef.current(undo(version)) }
        : undefined,
    })
  }

  // Toast buttons outlive the render that created them.
  const writeRef = useRef(runTaskWrite)
  useLayoutEffect(() => { writeRef.current = runTaskWrite })

  function planWrite(task: DaywiseTask, date: string, success: string, previous: string | null): TaskWrite {
    return {
      task,
      write: current => saveTaskChanges(current, { ...taskToDraft(current), planned_date: date }),
      success,
      undo: version => ({
        task: { ...task, planned_date: date || null, version },
        write: current => saveTaskChanges(current, { ...taskToDraft(current), planned_date: previous ?? '' }),
        success: 'Previous plan restored.',
      }),
    }
  }

  function canOpenTaskEditor() {
    if (
      !workspaceReady ||
      loading ||
      busy ||
      authBusy ||
      mutationLock.current ||
      editor ||
      isProtected()
    ) {
      warn(
        'Finish your current edit or refresh the workspace before opening another task.',
      )
      return false
    }

    return true
  }

  function openTask(task: DaywiseTask) {
    if (!canOpenTaskEditor()) return
    setEditor(task)
  }

  function openNewTask() {
    if (!canOpenTaskEditor()) return
    setNewPlannedDate(dateInTimeZone(timezone))
    setEditor('new')
  }

  function openNewForDate(date: string) {
    if (!canOpenTaskEditor()) return
    setNewPlannedDate(date)
    setEditor('new')
  }
  function planTaskForDate(task: DaywiseTask, date: string) {
    if (task.status !== 'open') return
    void runTaskWrite(planWrite(task, date, `Task planned for ${formatDate(date)}.`, task.planned_date))
  }
  async function saveEditor(draft: TaskDraft) {
    if (mutationLock.current || !workspaceReady) {
      throw new Error('Refresh the workspace before saving.')
    }

    mutationLock.current = true
    setBusy(true)
    const creating = editor === 'new'

    try {
      let sent = true
      if (creating) {
        await createTask(draft)
      } else if (editor) {
        dismissKey(`task:${editor.id}`)
        sent = (await saveTaskChanges(editor, draft)).sent
      } else {
        throw new Error('No task selected')
      }

      setEditor(null)

      await refreshAfterWrite()

      if (sent) notify({ kind: 'success', message: creating ? 'Task created.' : 'Task changes saved.' })
    } catch (caught) {
      try {
        await refresh()
        setSyncError('')
      } catch {
        setSyncError('Unable to refresh workspace.')
      }

      if (creating) {
        throw new Error(
          'Creation not confirmed. Copy your draft if needed, close this editor, ' +
          'refresh the workspace and check whether the task was already created ' +
          'before trying again. ' +
          (caught instanceof Error ? caught.message : ''),
        )
      }

      throw caught
    } finally {
      mutationLock.current = false
      setBusy(false)
    }
  }

  async function deleteEditorTask() {
    if (!editor || editor === 'new') return

    if (mutationLock.current || !workspaceReady) {
      throw new Error('Refresh the workspace before deleting.')
    }

    mutationLock.current = true
    setBusy(true)

    try {
      await deleteTask(editor)
      dismissKey(`task:${editor.id}`)
      setEditor(null)
      await refreshAfterWrite()
      notify({ kind: 'success', message: 'Task permanently deleted.' })
    } finally {
      mutationLock.current = false
      setBusy(false)
    }
  }

  async function reloadEditorTask() {
    if (!editor || editor === 'new') return
    const updated = await readTask(editor.id)
    await refresh()
    if (!updated) { setEditor(null); throw new Error('This task is no longer available.') }
    setEditor(updated)
  }
  function moveTask(task: DaywiseTask) {
    const today = dateInTimeZone(timezone)
    void runTaskWrite({
      ...planWrite(task, today, 'Task moved to today.', task.planned_date),
      write: async current => ({ sent: true, version: await moveToToday(current) }),
    })
  }
  function completionWrite(task: DaywiseTask): TaskWrite {
    const completing = task.status === 'open'
    return {
      task,
      write: async current => {
        if (!completing) return { sent: true, version: await changeCompletion(current) }
        setCompletingId(current.id)
        try {
          // Run the checkmark alongside the write before refreshing the list.
          const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
          const [version] = await Promise.all([
            changeCompletion(current),
            reduced ? undefined : new Promise(resolve => window.setTimeout(resolve, 260)),
          ])
          return { sent: true, version }
        } catch (error) {
          setCompletingId(null)
          throw error
        }
      },
      success: completing ? 'Task completed.' : 'Task reopened.',
      // Reopening has no Undo: completing again would replace the original completion time.
      undo: completing ? version => ({
        task: { ...task, status: 'completed', version },
        write: async current => ({ sent: true, version: await changeCompletion(current) }),
        success: 'Task reopened.',
      }) : undefined,
    }
  }
  function completeTask(task: DaywiseTask) { void runTaskWrite(completionWrite(task)) }
  async function newList() {
    const input = await listName()

    if (input === null) return

    if (!input.trim() || input.trim().length > 80) {
      warn('List name must be 1–80 characters.')
      return
    }

    if (!workspaceReady) {
      warn('Refresh the workspace first.')
      return
    }

    if (!await navigate('tasks')) return

    void mutateList(async () => {
      const id = await createList(input)
      setScope(`list:${id}`)
    }, 'List created.')
  }
  async function editList(list: DaywiseList) {
    const input = await listName(list.name)
    if (input === null || input.trim() === list.name) return
    if (!input.trim() || input.trim().length > 80) { warn('List name must be 1–80 characters.'); return }
    void mutateList(() => renameList(list, input), 'List renamed.')
  }
  async function removeList(list: DaywiseList) {
    if (!await confirm({
      title: 'Delete list?', message: `“${list.name}” will be deleted. Its tasks will move to Inbox.`,
      icon: 'trash', action: 'Delete list', destructive: true,
    })) return
    void mutateList(async () => { await deleteList(list); setScope('all') }, 'List deleted. Tasks were preserved in Inbox.')
  }
  async function mutateList(action: () => Promise<void>, success: string) {
    if (await mutate(action)) notify({ kind: 'success', message: success })
  }
  async function navigate(target: Route) {
    if (target === route && !editor) {
      setMobileMenu(false)
      return true
    }

    if (!await canLeave('leave this page')) return false

    setEditor(null)
    window.scrollTo({ top: 0, behavior: 'instant' })
    if (window.matchMedia('(orientation: portrait) and (max-width: 1024px)').matches) {
      document.querySelector('.app-right')?.scrollTo({ top: 0, behavior: 'instant' })
    }
    setRoute(target)
    setMobileMenu(false)

    return true
  }
  const activeCount = useMemo(() => tasks.filter(t => t.status === 'open').length, [tasks])
  const [finding, setFinding] = useState(false)
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' &&
          !editor && !mobileMenu && !document.querySelector('dialog[open]:not(.quick-find), [aria-modal="true"]')) {
        event.preventDefault()
        setFinding(true)
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [editor, mobileMenu])

  const today = dateInTimeZone(timezone)
  const overdueCount = tasks.filter(t => t.status === 'open' && t.due_date && t.due_date < today).length
  const { snoozed, snooze } = useOverdueSnooze(userId, today)
  const showOverdue = !loading && workspaceReady && overdueCount > 0 && (route === 'myday' || (route === 'tasks' && !snoozed))

  async function reviewOverdueTasks() {
    if (!await navigate('tasks')) return
    setScope('all')
    setSearch('')
    setReviewOverdue(true)
  }

  const overdueReminder = showOverdue && (snoozed ? (
    <button type="button" className="catch-up overdue-summary" onClick={() => void reviewOverdueTasks()}>
      <Icon name="alert" size={17}/>
      {overdueCount} overdue {overdueCount === 1 ? 'task' : 'tasks'} · Review
      <Icon name="chevron-right" size={16}/>
    </button>
  ) : (
    <OverdueBanner inline={route === 'myday'} count={overdueCount}
      onReview={() => void reviewOverdueTasks()}
      onLater={() => { snooze(); document.getElementById('workspace-main')?.focus({ preventScroll: true }) }}/>
  ))
  const addTask = route === 'myday' ? () => openNewForDate(dateInTimeZone(timezone)) : openNewTask
  const navContents = <>
    <div className="sidebar-brand">
      <DaywiseMark/><strong>Daywise</strong>
      {mobileMenu && (
        <button type="button" className="icon-button sidebar-close" aria-label="Close navigation" onClick={() => setMobileMenu(false)}>
          <Icon name="x" />
        </button>
      )}
    </div>
    <div className="sidebar-scroll"><div className="nav-group-label">WORKSPACE</div>
      <nav className="sidebar-nav" aria-label="Main navigation">
        {navigation.map(item => (
          <SidebarTab key={item.route} page={item.route} selected={route === item.route} onSelect={() => navigate(item.route)}>
            <span>{item.label}</span>
            {item.route === 'tasks' && <em>{activeCount}</em>}
            {!item.ready && <small className="nav-soon">Soon</small>}
          </SidebarTab>
        ))}
      </nav>
    <div className="sidebar-lists-header"><span>MY LISTS</span><button className="icon-button" title="Create task list" aria-label="Create task list" onClick={newList}><Icon name="plus" size={17}/></button></div>
    <nav className="sidebar-list-nav" aria-label="Task lists">{lists.map(list => <button key={list.id} className={scope === `list:${list.id}` && route === 'tasks' ? 'selected' : ''} onClick={async () => { if (await navigate('tasks')) setScope(`list:${list.id}`) }}><span className="list-color-dot"/>{list.name}<small>{tasks.filter(t => t.list_id === list.id && t.status === 'open').length}</small></button>)}{lists.length === 0 && <p className="sidebar-empty">No lists yet</p>}</nav></div>
    <SidebarTab page="settings" selected={route === 'settings'} onSelect={() => navigate('settings')}>
      Settings
    </SidebarTab>
    <div className="account-row">
      <div className="avatar">{name.trim()[0]?.toUpperCase() ?? 'U'}</div>
      <div><strong title={name}>{name}</strong><small>Private workspace</small></div>
      <button className="icon-button" onClick={() => void requestSignOut()} disabled={authBusy} title="Sign out" aria-label="Sign out"><Icon outline name="log-out" size={17}/></button>
    </div>
  </>

  return (
    <WorkspaceSyncContext.Provider value={guardContext}>
      <CompletingTask.Provider value={completingId}>
      <div className="app-shell">
    <aside id="workspace-sidebar" role={mobileMenu ? 'dialog' : undefined} aria-modal={mobileMenu || undefined} aria-label="Workspace sidebar" className={`sidebar ${mobileMenu ? 'mobile-open' : ''}`}>{navContents}</aside>
    {mobileMenu && <div className="mobile-menu-shade" aria-hidden="true" onClick={() => setMobileMenu(false)}/>}
    <div className="app-right" inert={mobileMenu}>
      <header className="topbar">
        <button type="button" className="icon-button mobile-menu-button" aria-label="Open navigation" aria-expanded={mobileMenu} aria-controls="workspace-sidebar" onClick={openMobileMenu}><DaywiseMark/><strong>Daywise</strong></button>
        <div className="route-title"><Icon outline name={navigation.find(item => item.route === route)?.icon ?? 'settings'} size={20}/>{navigation.find(item => item.route === route)?.label ?? 'Settings'}</div>
        <div className="topbar-right">
          <button type="button" title="Open command palette" aria-keyshortcuts="Control+K Meta+K" className="find-button" onClick={() => setFinding(true)}><Icon name="search" size={17}/><span>Search</span><kbd>{/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button>
          <button type="button" className="icon-button refresh-button" aria-label={syncing ? 'Refreshing tasks' : 'Refresh tasks and preferences'} title="Refresh tasks and preferences"
            disabled={manualRefreshCooling || loading || syncing || busy || authBusy || editor !== null}
            onClick={() => { if (isProtected()) { warn('Finish your current edit before refreshing.'); return } setManualRefreshCooling(true); void refreshWorkspace() }}>
            <Icon name="refresh" className={syncing ? 'rotating' : ''}/></button>
          <button aria-label="Add task" className={`btn topbar-add ${route === 'tasks' || route === 'myday' ? 'btn-primary' : 'btn-secondary'}`} onClick={addTask}><Icon name="plus" size={17}/><span className="add-word">Add</span><span>task</span></button>
          <button className="dock-profile" aria-label="Open Settings" onClick={() => navigate("settings")}>{name.trim()[0]?.toUpperCase()}</button>
        </div>
      </header>
      {finding && <QuickFind onClose={() => setFinding(false)} tasks={tasks} onOpen={openTask} onNew={addTask} pages={[
        ...navigation.map(item => ({ ...item, open: () => navigate(item.route) })),
        { label: 'Settings', icon: 'settings', open: () => navigate('settings') },
      ]}/>}
      <main id="workspace-main" tabIndex={-1} className="main-view" aria-busy={loading || busy}>
        {!hasSettings && <div className="notice-banner notice-warning"><Icon name="alert" size={17}/><span>Using {timezone} temporarily. Open Settings to confirm your timezone and enable date-based actions.</span></div>}
        {syncError && <div className="notice-banner notice-warning" role="alert"><Icon name="alert" size={17}/><span>{syncError}</span>{(route === 'myday' || route === 'tasks' || route === 'planner') && <button type="button" className="btn btn-small btn-secondary" disabled={syncing || busy} onClick={() => void refreshWorkspace()}>Retry</button>}</div>}
        {route === 'tasks' && overdueReminder}
        {authError && route !== 'settings' && <div className="notice-banner notice-error" role="alert"><span>{authError}</span></div>}
        <Suspense fallback={<div className="loading-state" role="status">Loading page…</div>}>
        {loading ? <div className="loading-state"><div className="loading-spinner"/> Loading your private workspace...</div> : route === 'myday' ?
          <MyDayPage onTool={navigate} userId={userId} reminder={overdueReminder} tasks={tasks} lists={lists} timezone={timezone} userName={name} onOpen={openTask} onComplete={completeTask} onMove={moveTask} onTasks={async () => { if (await navigate('tasks')) { setScope('all'); setSearch('') } }} onHabits={() => navigate('habits')} onFocus={() => navigate('focus')}/> : route === 'tasks' ?
          <TasksPage reviewOverdue={reviewOverdue} onReviewApplied={finishReview} tasks={tasks} lists={lists} timezone={timezone} scope={scope} onScope={setScope} search={search} onSearch={setSearch} onOpen={openTask} onComplete={completeTask} onMove={moveTask} onCreateList={newList} onRenameList={editList} onDeleteList={removeList}/> : route === 'planner' ?
          <PlannerPage userId={userId} tasks={tasks} lists={lists} timezone={timezone} weekStartsOn={weekStartsOn} busy={busy} onNewForDate={openNewForDate} onOpen={openTask} onPlan={planTaskForDate} onTasks={() => navigate('tasks')} /> :
          route === 'vault' ? <VaultPage key={userId} timezone={timezone} /> :
          route === 'habits' ? <HabitsPage key={userId} /> :
          route === 'focus' ? <FocusPage timezone={timezone} /> :
          route === 'insights' ? <InsightsPage timezone={timezone} /> :
          <SettingsPage
            userId={userId}
            key={userId}
            name={name}
            onPreferences={applyPreferences}
            onSignOut={requestSignOut}
            authBusy={authBusy}
            authError={authError}
          />}
        </Suspense>
      </main>
    </div>
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: 'absolute' }}>
      <defs>
        <filter id="daywise-dock-lens" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage href={dockLens} width="100%" height="100%" preserveAspectRatio="none" result="lens" />
          <feDisplacementMap in="SourceGraphic" in2="lens" scale="18" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
    <nav className="bottom-nav" inert={mobileMenu} aria-label="Mobile navigation">
      {navigation.map(item => {
        const DockIcon = dockIcons[item.route]
        const selected = route === item.route
        return (
        <button key={item.route} type="button" data-page={item.route}
          aria-label={item.route === 'tasks' ? `Tasks, ${activeCount} open` : item.label}
          aria-current={selected ? 'page' : undefined}
          className={selected ? 'active' : ''}
          onClick={() => navigate(item.route)}>
          <span className="dock-icon" aria-hidden="true">
            <DockIcon key={selected ? 'active' : 'idle'} size={22}
              variant={selected ? 'solid' : 'outline'}
              animate={selected && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'mount' : 'none'} />
            {item.route === 'tasks' && activeCount > 0 && <b>{activeCount > 99 ? '99+' : activeCount}</b>}
          </span>
        </button>
      )
      })}
    </nav>
    {editor !== null && <TaskEditor today={today} initialListId={editor === 'new' && route === 'tasks' && scope.startsWith('list:') ? lists.find(list => list.id === scope.slice(5))?.id : undefined} key={editor === 'new' ? `new:${newPlannedDate}` : `${editor.id}:${editor.version}`} initialPlannedDate={editor === 'new' ? newPlannedDate : undefined} task={editor === 'new' ? null : editor} lists={lists} onClose={() => setEditor(null)} onSave={saveEditor} onDelete={deleteEditorTask} onReload={reloadEditorTask} />}
    <ToastViewport hidden={editor !== null || mobileMenu} actionsDisabled={busy || authBusy || !workspaceReady}/>
  </div>
    </CompletingTask.Provider>
    </WorkspaceSyncContext.Provider>
  )
}

function App() {
  const { data: session, isPending, error: sessionError } = neon.auth.useSession()
  const [adultConfirmed, setAdultConfirmed] = useState(false)
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')

  async function signIn() {
    if (!adultConfirmed || authBusy) return
    setAuthBusy(true); setAuthError('')
    try {
      const result = await neon.auth.signIn.social({ provider: 'google', callbackURL: window.location.origin })
      if (result.error) throw new Error(result.error.message)
    } catch {
      setAuthError('Unable to sign in. Please try again.')
    } finally { setAuthBusy(false) }
  }
  async function signOut() {
    setAdultConfirmed(false)
    setAuthBusy(true); setAuthError('')
    try {
      const result = await neon.auth.signOut()
      if (result.error) throw new Error(result.error.message)
    } catch {
      setAuthError('Unable to sign out. Please try again.')
    } finally { setAuthBusy(false) }
  }

  if (!session?.user) return (
    <main className="welcome">
      <section className="welcome-copy">
        <div className="sidebar-brand"><DaywiseMark/><strong>Daywise</strong></div>
        <div className="welcome-message">
          <h1>A little clarity<br/>for your day.</h1>
          <p>Plan your tasks, build habits, and make time for focused work in one private space.</p>
          {!isPending && <label className="welcome-age">
            <input type="checkbox" checked={adultConfirmed} onChange={event => setAdultConfirmed(event.target.checked)} disabled={authBusy}/>
            I confirm that I am at least 18 years old, agree to the Terms of Service, and acknowledge the Privacy Policy.
          </label>}
          {isPending ? <p role="status">Checking your session…</p> :
            <button className="btn btn-primary auth-btn" onClick={() => void signIn()} disabled={authBusy || !adultConfirmed}>
              {authBusy ? 'Connecting…' : 'Continue with Google'} <Icon name="arrow-right" size={18}/>
            </button>}
          {(authError || sessionError) && <div className="inline-error" role="alert">{authError || 'Couldn’t check your session. Please sign in again.'}</div>}
        </div>
        <div className="welcome-footer">
          <LandscapeMotionToggle />
          <small>
            <Icon name="shield" size={16}/>
            Your workspace is linked to your Google account.
          </small>

          <p className="welcome-legal">
            By continuing, you agree to our{' '}
            <a href="/terms/">Terms of Service</a>
            {' '}and acknowledge our{' '}
            <a href="/privacy/">Privacy Policy</a>.
          </p>
        </div>
      </section>
      <div className="welcome-scene" aria-hidden="true"><LivingLandscape /></div>
    </main>
  )
  if (isPending || sessionError) return <main className="welcome"><section className="welcome-copy"><p role="status">Unable to verify session.</p><button onClick={() => void signOut()}>Sign out</button></section></main>
  return (
    <ActionDialogProvider key={session.user.id}>
    <NotificationProvider>
    <Workspace
      userId={session.user.id}
      name={session.user.name || 'You'}
      onSignOut={signOut}
      authBusy={authBusy}
      authError={authError}
    />
    </NotificationProvider>
    </ActionDialogProvider>
  )
}

export default App
