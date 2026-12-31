import { PhoneDetails } from './PhoneDetails'
import WeatherIcon from './WeatherIcon'
import { useWeather } from './LocalWeather'
import { priorityLabels } from '../types/daywise'
import { useCompactPortrait, usePhone } from '../usePhone'
import { useEffect, useMemo, useState } from 'react'
import Icon from './Icons'
import type { DaywiseList, DaywiseTask } from '../types/daywise'
import { dateInTimeZone, formatDate, sortTasks } from '../types/daywise'

type Props = {
  userId: string
  tasks: DaywiseTask[]
  lists: DaywiseList[]
  timezone: string
  weekStartsOn: number
  busy: boolean
  onNewForDate: (date: string) => void
  onOpen: (task: DaywiseTask) => void
  onPlan: (task: DaywiseTask, date: string) => void
  onTasks: () => void
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

function isoDate(year: number, month: number, day: number): string {
  return `${year.toString().padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const d = new Date(Date.UTC(year, monthNumber - 1 + delta, 1))
  return isoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, 1).slice(0, 7)
}

function gridDates(month: string, weekStartsOn: number): string[] {
  const [year, monthNumber] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year, monthNumber - 1, 1))
  const jsFirstWeekday = first.getUTCDay() // Sunday = 0
  const firstWeekday = weekStartsOn === 7 ? 0 : weekStartsOn // Settings: Monday = 1, Sunday = 7
  const offset = (jsFirstWeekday - firstWeekday + 7) % 7
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const cellCount = Math.ceil((offset + daysInMonth) / 7) * 7
  return Array.from({ length: cellCount }, (_, i) => {
    const d = new Date(Date.UTC(year, monthNumber - 1, i - offset + 1))
    return isoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
  })
}

function monthHeading(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)))
}

function PlannerIndicatorIcon({ kind }: { kind: 'planned' | 'due' | 'done' }) {
  return (
    <svg className={`planner-indicator-icon ${kind}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {kind === 'planned' ? <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 11h18" /></> : kind === 'due' ? <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l4 2" /></> : <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>}
    </svg>
  )
}

function PlannerCount({ kind, count }: { kind: 'planned' | 'due' | 'done'; count: number }) {
  return <span className={`planner-count ${kind}`}><PlannerIndicatorIcon kind={kind} /><span className="planner-count-full">{count > 99 ? '99+' : count}</span><span className="planner-count-compact">{count > 9 ? '9+' : count}</span></span>
}

function DayTask({ task, listName, dateContext, onOpen }: {
  task: DaywiseTask
  listName: string
  dateContext?: string
  onOpen: (task: DaywiseTask) => void
}) {
  return (
    <button type="button" className="planner-task" onClick={() => onOpen(task)}>
      <span className={`planner-priority-dot planner-priority-${task.priority}`} />
      <span className="planner-task-text">
        <strong className={task.status === 'completed' ? 'done-text' : ''}>{task.title}</strong>
        <small>
          {listName || 'Inbox'} · {priorityLabels[task.priority]} priority
          {task.due_date && <> · <time dateTime={task.due_date}>Due {formatDate(task.due_date, dateContext)}</time></>}
        </small>
      </span>
      <Icon name="chevron-right" size={17} />
    </button>
  )
}

export default function PlannerPage({
  userId,
  tasks, lists, timezone, weekStartsOn, busy,
  onNewForDate, onOpen, onPlan, onTasks,
}: Props) {
  const weather = useWeather(userId,true)
  const today = dateInTimeZone(timezone)
  const [selectedDate, setSelectedDate] = useState(today)
  const [month, setMonth] = useState(today.slice(0, 7))

  useEffect(() => {
    // The signed-in user's timezone defines "today".
    setSelectedDate(dateInTimeZone(timezone))
    setMonth(dateInTimeZone(timezone).slice(0, 7))
  }, [timezone])

  const phone = usePhone()
  // Shorten dates only when the agenda heading already shows the current year.
  const compactPortrait = useCompactPortrait()
  const dateContext = compactPortrait && selectedDate.slice(0, 4) === today.slice(0, 4) ? today : undefined
  const [wholeMonth, setWholeMonth] = useState(false)
  const week = phone && !wholeMonth
  function step(delta: number) {
    if (!week) return changeMonth(delta)
    const date = new Date(selectedDate + 'T00:00:00Z')
    date.setUTCDate(date.getUTCDate() + 7 * delta)
    chooseDate(date.toISOString().slice(0, 10))
  }
  const days = useMemo(() => gridDates(month, weekStartsOn), [month, weekStartsOn])
  const forecast = weather.reading?.days.find(day => day.date === selectedDate)
  const start = Math.floor(days.indexOf(selectedDate) / 7) * 7
  const names = useMemo(() => Object.fromEntries(lists.map(l => [l.id, l.name])), [lists])
  const planCounts = useMemo(() => {
    const counts = new Map<string, { open: number; done: number; due: number }>()
    for (const task of tasks) {
      if (task.planned_date) {
        const entry = counts.get(task.planned_date) ?? { open: 0, done: 0, due: 0 }
        if (task.status === 'open') entry.open++
        else entry.done++
        counts.set(task.planned_date, entry)
      }
      if (task.status === 'open' && task.due_date) {
        const entry = counts.get(task.due_date) ?? { open: 0, done: 0, due: 0 }
        entry.due++
        counts.set(task.due_date, entry)
      }
    }
    return counts
  }, [tasks])

  const selectedPlanned = sortTasks(tasks.filter(t => t.planned_date === selectedDate && t.status === 'open'))
  const selectedDone = sortTasks(tasks.filter(t => t.planned_date === selectedDate && t.status === 'completed'))
  const dueElsewhere = sortTasks(tasks.filter(t => t.status === 'open' && t.due_date === selectedDate && t.planned_date !== selectedDate))
  const unplanned = sortTasks(tasks.filter(t => t.status === 'open' && t.planned_date === null))
  const monthOpen = tasks.filter(t => t.status === 'open' && t.planned_date?.startsWith(`${month}-`)).length
  const monthDue = tasks.filter(t => t.status === 'open' && t.due_date?.startsWith(`${month}-`)).length
  const startDay = weekStartsOn === 7 ? 0 : weekStartsOn

  function changeMonth(delta: number) {
    const next = shiftMonth(month, delta)
    setMonth(next)
    setSelectedDate(`${next}-01`)
  }

  function chooseDate(date: string) {
    setSelectedDate(date)
    setMonth(date.slice(0, 7))
  }

  function goToday() {
    const now = dateInTimeZone(timezone)
    setSelectedDate(now)
    setMonth(now.slice(0, 7))
  }

  return (
    <div className="page-stack planner-page">
      <div className="page-title-row">
        <div>
          <h1>Planner</h1>
          <p className="page-subtitle">Planning a task leaves its due date unchanged.</p>
        </div>
      </div>

      <div className="planner-layout">
        <section className="planner-calendar" aria-label={week ? 'Weekly task calendar' : 'Monthly task calendar'}>
          <div className="planner-calendar-head">
            <div>
              <h2>{monthHeading(month)}</h2>
              <p>{timezone}</p>
              {phone && <button className="phone-week" type="button" aria-expanded={wholeMonth} onClick={() => setWholeMonth(!wholeMonth)}>{week ? 'Month' : 'Week'}</button>}
            </div>
            <div className="planner-calendar-actions">
              <button type="button" className="btn btn-secondary btn-small" onClick={goToday}>Today</button>
              <button type="button" className="planner-arrow" onClick={() => step(-1)} aria-label={week ? 'Previous week' : 'Previous month'}>
                <Icon name="chevron-right" size={18} className="planner-left-chevron" />
              </button>
              <button type="button" className="planner-arrow" onClick={() => step(1)} aria-label={week ? 'Next week' : 'Next month'}>
                <Icon name="chevron-right" size={18} />
              </button>
            </div>
          </div>
          <div hidden={week} className="planner-month-summary" role="group" aria-label="Open tasks this month">
            <span><strong>{monthOpen}</strong> planned</span>
            <span><strong>{monthDue}</strong> due</span>
            <span><strong>{unplanned.length}</strong> unscheduled overall</span>
          </div>
          <div className="planner-weekdays">
            {Array.from({ length: 7 }, (_, index) => (
              <span key={index}>{WEEKDAYS[(startDay + index) % 7]}</span>
            ))}
          </div>
          <div className="planner-calendar-grid">
            {(week ? days.slice(start, start + 7) : days).map(date => {
              const outlook = weather.reading?.days.find(day=>day.date===date)
              const counts = planCounts.get(date)
              const isSelected = date === selectedDate
              return (
                <button
                  type="button"
                  key={date}
                  onClick={() => chooseDate(date)}
                  aria-pressed={isSelected}
                  aria-current={date === today ? 'date' : undefined}
                  aria-label={`${formatDate(date)}${outlook ? ', '+outlook.sky+' '+outlook.high+' degrees Celsius' : ''}${counts?.open ? `, ${counts.open} open planned` : ''}${counts?.done ? `, ${counts.done} completed planned` : ''}${counts?.due ? `, ${counts.due} due` : ''}`}
                  className={`planner-day${date.slice(0, 7) !== month ? ' outside' : ''}${date === today ? ' today' : ''}${isSelected ? ' selected' : ''}`}
                >
                  <span className="planner-day-number">{Number(date.slice(8, 10))}</span>
                  {!phone && outlook && <span className="wx-planner" title={outlook.sky}><WeatherIcon name={outlook.sky} size={12}/> {outlook.high}°</span>}
                  <span className="planner-day-labels">
                    {Boolean(counts?.open) && <PlannerCount kind="planned" count={counts?.open ?? 0} />}
                    {Boolean(counts?.due) && <PlannerCount kind="due" count={counts?.due ?? 0} />}
                    {Boolean(counts?.done) && <PlannerCount kind="done" count={counts?.done ?? 0} />}
                  </span>
                </button>
              )
            })}
          </div>
          {weather.reading && <small>{phone && forecast ? <><WeatherIcon name={forecast.sky} size={16}/> {forecast.high}° high</> : 'Forecast'} · {weather.city?.name ?? 'Local'} · {weather.reading.source}</small>}
          <PhoneDetails label="Calendar key">
{phone && <p>Planning a task leaves its due date unchanged.</p>}<div className="planner-legend"><span className="planner-legend-item"><PlannerIndicatorIcon kind="planned" /> Planned</span><span className="planner-legend-item"><PlannerIndicatorIcon kind="due" /> Due</span><span className="planner-legend-item"><PlannerIndicatorIcon kind="done" /> Completed</span></div>
        </PhoneDetails>
</section>

        <div className="planner-right">
          <section className="planner-agenda" aria-labelledby="agenda-date">
            <div className="planner-section-head">
              <div><h2 id="agenda-date" aria-live="polite" aria-atomic="true">{selectedDate === today && 'Today · '}{formatDate(selectedDate)}</h2></div>
              <button type="button" className="btn btn-primary" onClick={() => onNewForDate(selectedDate)}><Icon name="plus" size={16} /> Plan a task</button>
            </div>
            {selectedPlanned.length > 0 && <h3 className="planner-subheading">Planned · {selectedPlanned.length}</h3>}
            {selectedPlanned.length ? <div className="planner-list">{selectedPlanned.map(t => <DayTask key={t.id} task={t} dateContext={dateContext} listName={names[t.list_id ?? ''] ?? ''} onOpen={onOpen} />)}</div> :
              <p className="planner-empty">Nothing planned for this date yet.</p>}
            {dueElsewhere.length > 0 && <>
              <h3 className="planner-subheading">Due but not planned for this day · {dueElsewhere.length}</h3>
              <div className="planner-list">{dueElsewhere.map(t => <DayTask key={t.id} task={t} dateContext={dateContext} listName={names[t.list_id ?? ''] ?? ''} onOpen={onOpen} />)}</div>
            </>}
            {selectedDone.length > 0 && <>
              <h3 className="planner-subheading">Completed · {selectedDone.length}</h3>
              <div className="planner-list">{selectedDone.map(t => <DayTask key={t.id} task={t} dateContext={dateContext} listName={names[t.list_id ?? ''] ?? ''} onOpen={onOpen} />)}</div>
            </>}
          </section>

          <section className="planner-backlog">
            <div className="planner-section-head">
              <div><h2>Unscheduled tasks <span className="count-bubble">{unplanned.length}</span></h2></div>
              <button type="button" className="text-link" onClick={onTasks}>All tasks <Icon name="chevron-right" size={14} /></button>
            </div>
            {unplanned.length ? <div className="planner-backlog-list">{unplanned.slice(0, 6).map(t => (
              <div className="planner-backlog-item" key={t.id}>
                <button type="button" className="planner-backlog-name" onClick={() => onOpen(t)}>{t.title}<small>{priorityLabels[t.priority]} · {t.due_date ? `Due ${formatDate(t.due_date)}` : 'No deadline'}</small></button>
                <button type="button" className="btn btn-small btn-secondary" disabled={busy} onClick={() => onPlan(t, selectedDate)} title={`Plan for ${formatDate(selectedDate)}`}>Plan</button>
              </div>
            ))}</div> : <p className="planner-empty">All open tasks have a planned date.</p>}
            {unplanned.length > 6 && <p className="planner-more">Showing 6 of {unplanned.length}. Open Tasks to see everything.</p>}
          </section>
        </div>
      </div>
    </div>
  )
}
