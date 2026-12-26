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
import PlannerPage from './components/PlannerPage'
import VaultPage from './components/VaultPage'
import FocusPage from './components/FocusPage'
import InsightsPage from './components/InsightsPage'
import HabitsPage from "./components/HabitsPage";
import MyDayOverview from './components/MyDayOverview'
import SettingsPage from './components/SettingsPage'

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
type TaskScope = 'all' | 'inbox' | 'completed' | `list:${string}`

const navigation: { route: Route; label: string; icon: IconName; ready: boolean }[] = [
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

function PriorityBadge({ priority }: { priority: Priority }) {
  return <Badge kind={priority}><span className={`priority-dot ${priority}`} />{priority[0].toUpperCase() + priority.slice(1)}</Badge>
}

function DateLabel({ date, today, danger }: { date: string | null; today: string; danger?: boolean }) {
  if (!date) return <span className="muted">—</span>
  const overdue = danger && date < today
  return <span className={overdue ? 'date-overdue' : date === today ? 'date-today' : ''}>{date === today ? 'Today' : formatDate(date)}</span>
}

function PageTitle({ eyebrow, title, caption, action }: { eyebrow: string; title: string; caption: string; action?: ReactNode }) {
  return (
    <div className="page-title-row">
      <div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="page-subtitle">{caption}</p></div>
      {action && <div className="title-action">{action}</div>}
    </div>
  )
}

function TaskCard({ task, listName, today, onOpen, onComplete, onMove, compact = false }: {
  task: DaywiseTask; listName: string; today: string; onOpen: (task: DaywiseTask) => void
  onComplete: (task: DaywiseTask) => void; onMove?: (task: DaywiseTask) => void; compact?: boolean
}) {
  return (
    <div className={`task-card task-card-${task.priority} ${compact ? 'task-card-compact' : ''}`}>
      <button className={`task-checkbox ${task.status === 'completed' ? 'is-checked' : ''}`}
        title={task.status === 'completed' ? 'Reopen task' : 'Mark task complete'}
        aria-label={`${task.status === 'completed' ? 'Reopen' : 'Complete'} ${task.title}`}
        onClick={() => onComplete(task)}><Icon name="check" size={13} /></button>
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
  return <div className="empty-state"><div className="empty-symbol"><Icon name={icon} size={24} /></div><h3>{title}</h3><p>{subtitle}</p>{action}</div>
}

function MyDayPage({
  tasks,
  lists,
  timezone,
  userName,
  onNew,
  onOpen,
  onComplete,
  onMove,
  onTasks,
  onHabits,
  onFocus,
  overdueReminderShown,
}: {
  overdueReminderShown: boolean;
  tasks: DaywiseTask[];
  lists: DaywiseList[];
  timezone: string;
  userName: string;

  onNew: () => void;
  onOpen: (t: DaywiseTask) => void;
  onComplete: (t: DaywiseTask) => void;
  onMove: (t: DaywiseTask) => void;

  onTasks: () => void;
  onHabits: () => void;
  onFocus: () => void;
}) {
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
  const percent = totalToday ? Math.round((doneToday.length / totalToday) * 100) : 0
  const [filter, setFilter] = useState<'plan' | 'later' | 'done'>('plan')
  const names = Object.fromEntries(lists.map(list => [list.id, list.name]))
  const firstName = userName.trim().split(/\s+/)[0] || 'there'
  const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: timezone }).format(now)
  const carry = unfinished.filter(t => !t.due_date || t.due_date >= today)
  const pastDue = overdue.filter(t => t.planned_date !== today)
  const reviewCount = carry.length + pastDue.length
  const stripOverdue = overdueReminderShown ? 0 : pastDue.length
  const tabs = [
    { id: 'plan', title: 'Today', count: todayOpen.length },
    { id: 'later', title: 'Catch up', count: reviewCount },
    { id: 'done', title: 'Completed', count: doneToday.length },
  ] as const
  function cards(items: DaywiseTask[]) {
    return items.map(t => <TaskCard key={t.id} task={t} listName={names[t.list_id ?? ''] ?? ''}
      today={today} onOpen={onOpen} onComplete={onComplete} onMove={onMove} compact/>)
  }
  return <div className="page-stack day-page">
    <section className="day-hero">
      <LivingLandscape timezone={timezone} />
      <div className="hero-content">
        <p className="day-date"><Icon name="calendar" size={16}/>{date}</p>
        <h1>{timeGreeting(timezone, now)}, {firstName}.</h1>
        <p>{totalToday === 0 ? 'Your day is open. What would you like to do?' : todayOpen.length === 0
          ? 'All your tasks for today are complete.' : `You have ${todayOpen.length} ${todayOpen.length === 1 ? 'task' : 'tasks'} left for today.`}</p>
        {totalToday > 0 && <div className="day-progress">
          <div className="day-meter" role="progressbar" aria-label="Today’s task progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <div style={{ width: percent + '%' }} />
          </div>
          <b>{doneToday.length} of {totalToday} done</b>
        </div>}
      </div>
    </section>
    <div className="dashboard-grid">
      <section className="agenda">
        <div className="agenda-heading"><h2>My tasks</h2>
          <button className="text-link" onClick={onTasks}>All tasks <Icon name="arrow-right" size={16}/></button>
        </div>
        <div className="agenda-tabs" role="group" aria-label="Show tasks">
          {tabs.map(tab => <button type="button" key={tab.id} aria-pressed={filter === tab.id} onClick={() => setFilter(tab.id)}>
            {tab.title} <span>{tab.count}</span></button>)}
        </div>
        {filter === 'plan' && <>
          {todayOpen.length ? cards(todayOpen) :
            <EmptyState icon={doneToday.length ? 'check' : 'calendar'} title={doneToday.length ? 'You’re all caught up' : 'Nothing planned for today'}
              subtitle={reviewCount ? 'Review earlier plans or add something new.' : 'Add a task here to put it on today’s plan.'}/>}
          <button className="agenda-add" onClick={onNew}><Icon name="plus" size={18}/> Add a task for today</button>
          {stripOverdue + carry.length > 0 && <button className="catch-up" onClick={() => setFilter('later')}>
            <Icon name="clock" size={17}/>{[stripOverdue && `${stripOverdue} overdue`, carry.length && `${carry.length} unfinished from earlier`].filter(Boolean).join(' · ')}<Icon name="chevron-right" size={16}/>
          </button>}
        </>}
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

function TasksPage({ tasks, lists, timezone, scope, onScope, search, onSearch, onNew, onOpen, onComplete, onMove, onCreateList, onRenameList, onDeleteList, reviewOverdue, onReviewApplied }: {
  reviewOverdue: boolean; onReviewApplied: () => void
  tasks: DaywiseTask[]; lists: DaywiseList[]; timezone: string; scope: TaskScope; onScope: (s: TaskScope) => void
  search: string; onSearch: (s: string) => void; onNew: () => void; onOpen: (t: DaywiseTask) => void
  onComplete: (t: DaywiseTask) => void; onMove: (t: DaywiseTask) => void
  onCreateList: () => void; onRenameList: (list: DaywiseList) => void; onDeleteList: (list: DaywiseList) => void
}) {
  const [priority, setPriority] = useState<'all' | Priority>('all')
  const [due, setDue] = useState<'any' | 'today' | 'overdue' | 'upcoming' | 'none'>('any')
  useEffect(() => {
    if (!reviewOverdue) return
    setPriority('all')
    setDue('overdue')
    onReviewApplied()
  }, [reviewOverdue, onReviewApplied])
  const today = dateInTimeZone(timezone)
  const names = Object.fromEntries(lists.map(list => [list.id, list.name]))
  const label = scope === 'all' ? 'All tasks' : scope === 'inbox' ? 'Inbox' : scope === 'completed' ? 'Completed' : (lists.find(l => `list:${l.id}` === scope)?.name ?? 'Task list')
  const filtered = sortTasks(tasks.filter(t => {
    if (scope === 'completed' ? t.status !== 'completed' : t.status !== 'open') return false
    if (scope === 'inbox' && t.list_id !== null) return false
    if (scope.startsWith('list:') && t.list_id !== scope.slice(5)) return false
    if (priority !== 'all' && t.priority !== priority) return false
    if (due === 'today' && t.due_date !== today) return false
    if (due === 'overdue' && !(t.due_date && t.due_date < today)) return false
    if (due === 'upcoming' && !(t.due_date && t.due_date > today)) return false
    if (due === 'none' && t.due_date !== null) return false
    const query = search.trim().toLocaleLowerCase()
    return !query || `${t.title} ${t.description ?? ''} ${names[t.list_id ?? ''] ?? ''}`.toLocaleLowerCase().includes(query)
  }))
  const activeCount = tasks.filter(t => t.status === 'open').length
  const overdueCount = tasks.filter(t => t.status === 'open' && t.due_date && t.due_date < today).length
  const selectedList = scope.startsWith('list:') ? lists.find(l => l.id === scope.slice(5)) : null

  return <div className="page-stack">
    <PageTitle eyebrow="Tasks" title={label} caption="Search, filter, or open a task to edit it."
      action={<button className="btn btn-primary" onClick={onNew}><Icon name="plus" /> New task</button>} />
    <div className="task-pills" role="group" aria-label="Task lists">
      <button className={scope === 'all' ? 'selected' : ''} aria-pressed={scope === 'all'} onClick={() => onScope('all')}>All tasks <span>{activeCount}</span></button>
      <button className={scope === 'inbox' ? 'selected' : ''} aria-pressed={scope === 'inbox'} onClick={() => onScope('inbox')}>Inbox <span>{tasks.filter(t => t.status === 'open' && !t.list_id).length}</span></button>
      <button className={scope === 'completed' ? 'selected' : ''} aria-pressed={scope === 'completed'} onClick={() => onScope('completed')}>Completed <span>{tasks.filter(t => t.status === 'completed').length}</span></button>
      {lists.map(l => <button key={l.id} className={scope === `list:${l.id}` ? 'selected' : ''} aria-pressed={scope === `list:${l.id}`} onClick={() => onScope(`list:${l.id}`)}>{l.name}</button>)}
      <button className="pill-add" onClick={onCreateList} title="Create list" aria-label="Create list"><Icon name="plus" size={16}/></button>
    </div>
    {selectedList && <div className="list-actions"><span>Managing “{selectedList.name}”</span><button className="text-link" onClick={() => onRenameList(selectedList)}><Icon name="edit" size={14}/> Rename list</button><button className="text-link danger-link" onClick={() => onDeleteList(selectedList)}><Icon name="trash" size={14}/> Delete list</button></div>}
    <div className="toolbar tasks-toolbar"><label className="toolbar-search"><Icon name="search" size={18}/><input value={search} onChange={e => onSearch(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" /></label>
      <label className="toolbar-select"><Icon name="filter" size={17}/><select value={priority} onChange={e => setPriority(e.target.value as typeof priority)} aria-label="Filter priority"><option value="all">All priorities</option><option value="high">High priority</option><option value="medium">Medium priority</option><option value="low">Low priority</option></select></label>
      <label className="toolbar-select"><Icon name="calendar" size={17}/><select value={due} onChange={e => setDue(e.target.value as typeof due)} aria-label="Filter due date"><option value="any">Any due date</option><option value="overdue">Overdue</option><option value="today">Due today</option><option value="upcoming">Upcoming</option><option value="none">No due date</option></select></label>
    </div>
    <div className="sort-hint"><Icon name="list" size={15}/> Sorted by priority (high to low), then due date</div>
    {filtered.length ? <section className="task-table"><div className="task-table-header"><span>Task details</span><span>List</span><span>Priority</span><span>Planned</span><span>Due date</span><span>Actions</span></div>
      {filtered.map(task => <div className={`task-table-row priority-line-${task.priority}`} key={task.id}>
        <div className="task-name-cell"><button className={`task-checkbox ${task.status === 'completed' ? 'is-checked' : ''}`} onClick={() => onComplete(task)} title={task.status === 'completed' ? 'Reopen' : 'Mark done'} aria-label={`${task.status === 'completed' ? 'Reopen' : 'Complete'} ${task.title}`}><Icon name="check" size={13}/></button><button className={`task-name-button ${task.status === 'completed' ? 'done-text' : ''}`} onClick={() => onOpen(task)}>{task.title}{task.description && <small>{task.description}</small>}</button></div>
        <div className="table-list-name"><Icon name="folder" size={14}/>{names[task.list_id ?? ''] ?? 'Inbox'}</div>
        <div><PriorityBadge priority={task.priority}/></div><div className="table-date"><DateLabel date={task.planned_date} today={today}/></div><div className="table-date"><DateLabel date={task.due_date} today={today} danger={task.status === 'open'}/></div>
        <div className="table-actions"><button className="icon-button" aria-label={`Edit ${task.title}`} title="Edit" onClick={() => onOpen(task)}><Icon name="edit" size={17}/></button>{task.status === 'open' && task.planned_date !== today && <button className="icon-button" aria-label={`Move ${task.title} to today`} title="Move to today" onClick={() => onMove(task)}><Icon name="calendar" size={17}/></button>}</div>
      </div>)}</section> : <EmptyState icon="inbox" title="No tasks found" subtitle="Try clearing your search or filters, or create a new task." action={<button className="btn btn-primary" onClick={onNew}><Icon name="plus" size={16}/> Add a task</button>}/>}
    <div className="table-footer"><span>Showing {filtered.length} task{filtered.length === 1 ? '' : 's'} · {activeCount} open · {overdueCount} overdue</span></div>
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

  useEffect(() => {
    if (!mobileMenu) return

    const desktop = window.matchMedia('(min-width: 768px)')

    if (desktop.matches) {
      setMobileMenu(false)
      return
    }

    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null

    const sidebar = document.getElementById('workspace-sidebar')
    const firstButton =
      sidebar?.querySelector<HTMLButtonElement>(
        '.sidebar-nav button.active',
      ) ??
      sidebar?.querySelector<HTMLButtonElement>(
        '.sidebar-nav button',
      )

    firstButton?.focus()

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setMobileMenu(false)
      }
    }

    function handleResize() {
      if (desktop.matches) {
        setMobileMenu(false)
      }
    }

    window.addEventListener('keydown', handleEscape)
    desktop.addEventListener('change', handleResize)

    return () => {
      window.removeEventListener('keydown', handleEscape)
      desktop.removeEventListener('change', handleResize)

      if (!desktop.matches && previousFocus?.isConnected) {
        previousFocus.focus()
      }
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
    setNewPlannedDate('')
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
      write: async current => ({ sent: true, version: await changeCompletion(current) }),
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
    setRoute(target)
    setMobileMenu(false)

    return true
  }
  const activeCount = useMemo(() => tasks.filter(t => t.status === 'open').length, [tasks])
  const [finding, setFinding] = useState(false)
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' &&
          !editor && !mobileMenu && !document.querySelector('[aria-modal="true"]')) {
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
  const showOverdue = !loading && workspaceReady && !snoozed && overdueCount > 0 && (route === 'myday' || route === 'tasks')

  async function reviewOverdueTasks() {
    if (!await navigate('tasks')) return
    setScope('all')
    setSearch('')
    setReviewOverdue(true)
  }

  const addTask = route === 'myday' ? () => openNewForDate(dateInTimeZone(timezone)) : openNewTask
  const navContents = <>
    <div className="sidebar-brand"><DaywiseMark/><strong>Daywise</strong></div>
    <div className="sidebar-scroll"><div className="nav-group-label">WORKSPACE</div><nav className="sidebar-nav" aria-label="Main navigation">{navigation.map(item => <button type="button" key={item.route} aria-current={route === item.route ? 'page' : undefined} className={route === item.route ? 'active' : ''} onClick={() => navigate(item.route)}><Icon name={item.icon} size={19}/><span>{item.label}</span>{item.route === 'tasks' && <em>{activeCount}</em>}{!item.ready && <small className="nav-soon">Soon</small>}</button>)}</nav>
    <div className="sidebar-lists-header"><span>MY LISTS</span><button className="icon-button" title="Create task list" aria-label="Create task list" onClick={newList}><Icon name="plus" size={17}/></button></div>
    <nav className="sidebar-list-nav" aria-label="Task lists">{lists.map(list => <button key={list.id} className={scope === `list:${list.id}` && route === 'tasks' ? 'selected' : ''} onClick={async () => { if (await navigate('tasks')) setScope(`list:${list.id}`) }}><span className="list-color-dot"/>{list.name}<small>{tasks.filter(t => t.list_id === list.id && t.status === 'open').length}</small></button>)}{lists.length === 0 && <p className="sidebar-empty">No lists yet</p>}</nav></div>
    <button
      type="button"
      className={`sidebar-settings ${route === 'settings' ? 'active' : ''}`}
      aria-current={route === 'settings' ? 'page' : undefined}
      onClick={() => navigate('settings')}
    >
      <Icon name="settings" size={19} />
      Settings
    </button>
    <div className="account-row">
      <div className="avatar">{name.trim()[0]?.toUpperCase() ?? 'U'}</div>
      <div><strong title={name}>{name}</strong><small>Private workspace</small></div>
      <button className="icon-button" onClick={() => void requestSignOut()} disabled={authBusy} title="Sign out" aria-label="Sign out"><Icon name="log-out" size={17}/></button>
    </div>
  </>

  return (
    <WorkspaceSyncContext.Provider value={guardContext}>
      <div className="app-shell">
    <aside id="workspace-sidebar" className={`sidebar ${mobileMenu ? 'mobile-open' : ''}`}>{navContents}</aside>
    {mobileMenu && <button type="button" className="mobile-menu-shade" aria-label="Close navigation" onClick={() => setMobileMenu(false)}/>}
    <div className="app-right">
      <header className="topbar">
        <button type="button" className="icon-button mobile-menu-button" aria-label="Open navigation" aria-expanded={mobileMenu} aria-controls="workspace-sidebar" onClick={() => setMobileMenu(value => !value)}><Icon name="menu"/></button>
        <div className="route-title"><Icon name={navigation.find(item => item.route === route)?.icon ?? 'settings'} size={20}/>{navigation.find(item => item.route === route)?.label ?? 'Settings'}</div>
        <div className="topbar-right">
          <button type="button" title="Search tasks and pages" aria-keyshortcuts="Control+K Meta+K" className="find-button" onClick={() => setFinding(true)}><Icon name="search" size={17}/><span>Search</span><kbd>{/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button>
          <button type="button" className="icon-button refresh-button" aria-label={syncing ? 'Refreshing tasks' : 'Refresh tasks and preferences'} title="Refresh tasks and preferences"
            disabled={manualRefreshCooling || loading || syncing || busy || authBusy || editor !== null}
            onClick={() => { if (isProtected()) { warn('Finish your current edit before refreshing.'); return } setManualRefreshCooling(true); void refreshWorkspace() }}>
            <Icon name="refresh" className={syncing ? 'rotating' : ''}/></button>
          <button className="btn btn-primary topbar-add" onClick={addTask}><Icon name="plus" size={17}/> Add task</button>
        </div>
      </header>
      {finding && <QuickFind onClose={() => setFinding(false)} tasks={tasks} onOpen={openTask} pages={[
        ...navigation.map(item => ({ ...item, open: () => navigate(item.route) })),
        { label: 'Settings', icon: 'settings', open: () => navigate('settings') },
      ]}/>}
      <main id="workspace-main" tabIndex={-1} className="main-view" aria-busy={loading || busy}>
        {!hasSettings && <div className="notice-banner notice-warning"><Icon name="alert" size={17}/><span>Using {timezone} temporarily. Open Settings to confirm your timezone and enable date-based actions.</span></div>}
        {syncError && <div className="notice-banner notice-warning" role="alert"><Icon name="alert" size={17}/><span>{syncError}</span>{(route === 'myday' || route === 'tasks' || route === 'planner') && <button type="button" className="btn btn-small btn-secondary" disabled={syncing || busy} onClick={() => void refreshWorkspace()}>Retry</button>}</div>}
        {showOverdue && <OverdueBanner count={overdueCount} onReview={() => void reviewOverdueTasks()} onLater={() => { snooze(); document.getElementById('workspace-main')?.focus({ preventScroll: true }) }}/>}
        {authError && route !== 'settings' && <div className="notice-banner notice-error" role="alert"><span>{authError}</span></div>}
        {loading ? <div className="loading-state"><div className="loading-spinner"/> Loading your private workspace...</div> : route === 'myday' ?
          <MyDayPage overdueReminderShown={showOverdue} tasks={tasks} lists={lists} timezone={timezone} userName={name} onNew={addTask} onOpen={openTask} onComplete={completeTask} onMove={moveTask} onTasks={async () => { if (await navigate('tasks')) { setScope('all'); setSearch('') } }} onHabits={() => navigate('habits')} onFocus={() => navigate('focus')}/> : route === 'tasks' ?
          <TasksPage reviewOverdue={reviewOverdue} onReviewApplied={finishReview} tasks={tasks} lists={lists} timezone={timezone} scope={scope} onScope={setScope} search={search} onSearch={setSearch} onNew={openNewTask} onOpen={openTask} onComplete={completeTask} onMove={moveTask} onCreateList={newList} onRenameList={editList} onDeleteList={removeList}/> : route === 'planner' ?
          <PlannerPage tasks={tasks} lists={lists} timezone={timezone} weekStartsOn={weekStartsOn} busy={busy} onNewForDate={openNewForDate} onOpen={openTask} onPlan={planTaskForDate} onTasks={() => navigate('tasks')} /> :
          route === 'vault' ? <VaultPage key={userId} timezone={timezone} /> :
          route === 'habits' ? <HabitsPage key={userId} /> :
          route === 'focus' ? <FocusPage timezone={timezone} /> :
          route === 'insights' ? <InsightsPage timezone={timezone} /> :
          <SettingsPage
            key={userId}
            name={name}
            onPreferences={applyPreferences}
            onSignOut={requestSignOut}
            authBusy={authBusy}
            authError={authError}
          />}
      </main>
    </div>
    <nav className="bottom-nav" aria-label="Mobile navigation">
      {navigation.slice(0, 3).map(item => (
        <button
          type="button"
          key={item.route}
          className={route === item.route ? 'active' : ''}
          aria-current={route === item.route ? 'page' : undefined}
          onClick={() => navigate(item.route)}
        >
          <Icon name={item.icon} size={21} />
          <span>{item.label}</span>
        </button>
      ))}

      <button
        type="button"
        className={
          mobileMenu ||
          !navigation.slice(0, 3).some(item => item.route === route)
            ? 'active'
            : ''
        }
        aria-label={undefined}
        aria-expanded={mobileMenu}
        aria-controls="workspace-sidebar"
        onClick={() => setMobileMenu(value => !value)}
      >
        <Icon name="menu" size={21} />
        <span>More</span>
        <span className="bottom-more-context">{mobileMenu ? 'Close' : route === 'settings' ? 'Settings' : navigation.slice(3).find(item => item.route === route)?.label ?? 'Pages'}</span>
      </button>

      <button type="button" aria-label="Add task" onClick={addTask}>
        <span className="bottom-add"><Icon name="plus" size={21} /></span>
        <span>Add</span>
      </button>
    </nav>
    {editor !== null && <TaskEditor initialListId={editor === 'new' && route === 'tasks' && scope.startsWith('list:') ? lists.find(list => list.id === scope.slice(5))?.id : undefined} key={editor === 'new' ? `new:${newPlannedDate}` : `${editor.id}:${editor.version}`} initialPlannedDate={editor === 'new' ? newPlannedDate : undefined} task={editor === 'new' ? null : editor} lists={lists} onClose={() => setEditor(null)} onSave={saveEditor} onDelete={deleteEditorTask} onReload={reloadEditorTask} />}
    <ToastViewport hidden={editor !== null} actionsDisabled={busy || authBusy || !workspaceReady}/>
  </div>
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
