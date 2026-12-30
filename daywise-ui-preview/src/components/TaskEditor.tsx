import { usePhone } from '../usePhone'
import { priorityLabels } from '../types/daywise'
import { useEffect, useRef, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useActionDialog } from './ActionDialog'
import Icon from './Icons'
import type { DaywiseList, DaywiseTask, Priority, TaskDraft } from '../types/daywise'
import { taskToDraft } from '../types/daywise'
import { isVersionConflict } from '../types/daywise'
import { useLeaveGuard } from '../lib/workspaceSync'

type Props = {
  today: string
  task: DaywiseTask | null
  initialListId?: string
  initialPlannedDate?: string
  lists: DaywiseList[]
  onClose: () => void
  onSave: (draft: TaskDraft) => Promise<void>
  onDelete: () => Promise<void>
  onReload: () => Promise<void>
}

export default function TaskEditor({ today, task, initialListId, initialPlannedDate, lists, onClose, onSave, onDelete, onReload }: Props) {
  const original = useMemo(() => {
    const draft = taskToDraft(task)
    return task ? draft : { ...draft, list_id: initialListId ?? '', planned_date: initialPlannedDate ?? '' }
  }, [task, initialListId, initialPlannedDate])
  const [draft, setDraft] = useState<TaskDraft>(original)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { confirm } = useActionDialog()
  const [modal, setModal] = useState<'delete' | 'conflict' | null>(null)
  const dirty = JSON.stringify(original) !== JSON.stringify(draft)
  const [createUncertain, setCreateUncertain] = useState(false)

  useLeaveGuard('task draft', dirty, busy)

  const phone = usePhone()
  const plannedChoices = ['Today', 'Tomorrow', 'Next week'].map((label, i) => {
    const date = new Date(today + 'T00:00:00Z')
    date.setUTCDate(date.getUTCDate() + [0, 1, 7][i])
    return { label, value: date.toISOString().slice(0, 10) }
  })
  const listName = lists.find(list => list.id === draft.list_id)?.name.toLowerCase()
  const editor = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = editor.current!
    dialog.showModal()
    dialog.querySelector('input')?.focus()
    return () => dialog.close()
  }, [])

  const update = <K extends keyof TaskDraft>(key: K, value: TaskDraft[K]) =>
    setDraft(previous => ({ ...previous, [key]: value }))

  async function requestClose() {
    if (busy) return
    if (!dirty || await confirm({
      title: 'Discard unsaved changes?', message: 'Your unsaved changes to this task will be lost.',
      icon: 'alert', cancel: 'Keep editing', action: 'Discard changes', destructive: true,
    })) onClose()
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || createUncertain) return
    setError('')
    if (!draft.title.trim() || draft.title.trim().length > 200) {
      setError('A task title must be between 1 and 200 characters.')
      return
    }
    if (draft.description.length > 5000) {
      setError('Description must be 5,000 characters or less.')
      return
    }
    setBusy(true)
    try {
      await onSave(draft)
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Unable to save task.'
      setError(message)
      if (!task && message.includes('Creation not confirmed.')) {
        setCreateUncertain(true)
      }
      if (isVersionConflict(message) || message.includes('title was saved')) setModal('conflict')
    } finally {
      setBusy(false)
    }
  }

  async function deleteConfirmed() {
    setBusy(true)
    setError('')
    try {
      await onDelete()
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Unable to delete task.'
      setError(message)
      setModal(isVersionConflict(message) ? 'conflict' : null)
    } finally {
      setBusy(false)
    }
  }

  async function reloadLatest() {
    setBusy(true)
    try {
      await onReload()
      setModal(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Failed to refresh task.')
      setModal(null)
    } finally {
      setBusy(false)
    }
  }

  const fields = <>
          <label className="field">
            <span>Task title <span className="required">*</span></span>
            <input required maxLength={200} value={draft.title}
              onChange={event => update('title', event.target.value)} placeholder="What needs to get done?" />
          </label>
          <label className="field">
            <span>Description</span>
            <textarea rows={phone ? 2 : 5} maxLength={5000} value={draft.description}
              onChange={event => update('description', event.target.value)} placeholder="Add a little context..." />
            {draft.description.length > 0 && <small>{draft.description.length} / 5,000</small>}
          </label>
          <fieldset className="priority-picker">
            <legend>Priority</legend>
            <div className="priority-choices">
              {(['high', 'medium', 'low'] as Priority[]).map(priority => (
                <label key={priority}
                  className={`priority-choice ${draft.priority === priority ? `selected ${priority}` : ''}`}>
                  <input type="radio" name="priority" value={priority}
                    checked={draft.priority === priority}
                    onChange={() => update('priority', priority)} />
                  {priorityLabels[priority]}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="editor-two-cols">
            <label className="field"><span>Planned date</span>
              <input type="date" value={draft.planned_date} onChange={e => update('planned_date', e.target.value)} /></label>
            <label className="field"><span>Due date</span>
              <input type="date" value={draft.due_date} onChange={e => update('due_date', e.target.value)} /></label>
          </div>
          {!task && <div className="planned-choices" role="group" aria-label="Quick planned date">
            {plannedChoices.map(({ label, value }) => (
              <button key={label} type="button" aria-pressed={draft.planned_date === value}
                onClick={() => update('planned_date', value)}>{label}</button>
            ))}
          </div>}
          <label className="field task-list-field" data-list={listName}><span>List</span>
            <select value={draft.list_id} onChange={e => update('list_id', e.target.value)}>
              <option value="">Inbox (no list)</option>
              {lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
            </select>
          </label>
          {task && <div className="editor-version"><Icon name="shield" size={15} /> Other-device changes will trigger a refresh</div>}
          {error && <div className="inline-error" role="alert"><Icon name="alert" size={17} /> {error}</div>}
  </>
  return (
    <dialog ref={editor} className={task ? 'editor-overlay' : 'editor-overlay new-task'} aria-label={task ? 'Edit task' : 'Create task'}
      onCancel={event => {
        event.preventDefault()
        if (busy) return
        if (modal) setModal(null)
        else requestClose()
      }}>
      <button type="button" tabIndex={-1} disabled={!!modal} className="editor-backdrop" onClick={requestClose} aria-label="Close task editor" />
      <div className="task-editor" inert={!!modal}>
        <div className="editor-header">
          <div>
            <h2>{task ? 'Edit task' : 'New task'}</h2>
            {!task && <p>Capture a task for today or schedule ahead</p>}
          </div>
          <button className="icon-button" type="button" aria-label="Close editor" onClick={requestClose}><Icon name="x" /></button>
        </div>
        <form onSubmit={save} className="editor-form">
          {phone || !task ? <div className="editor-fields">{fields}</div> : fields}
          <div className="editor-footer">
            {task ? <button className="btn btn-danger-ghost" type="button" disabled={busy} onClick={() => setModal('delete')}><Icon name="trash" size={16} /> Delete</button> : <span />}
            <div className="footer-right">
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={requestClose}>Cancel</button>
              <button
                className="btn btn-primary"
                type="submit"
                disabled={busy || createUncertain || !draft.title.trim() || (Boolean(task) && !dirty)}
              >
                {!task && !busy && <Icon name="plus" size={15} />}
                {busy ? 'Saving...' : task ? 'Save changes' : 'Create task'}
              </button>
            </div>
          </div>
        </form>
      </div>
      {modal && (
        <div className="modal-shade">
          <section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title">
            <div className={`dialog-symbol ${modal === 'delete' ? 'danger' : ''}`}><Icon name={modal === 'conflict' ? 'refresh' : 'alert'} size={22} /></div>
            <h3 id="dialog-title">
              {modal === 'delete' ? 'Permanently delete task?' : 'Editing conflict detected'}
            </h3>
            <p>{modal === 'delete'
                ? `“${task?.title ?? 'This task'}” will be permanently deleted. This cannot be undone.`
                : 'This task may have changed elsewhere. Reload the latest version before editing again. Your current draft will be discarded if you reload.'}</p>
            <div className="dialog-actions">
              <button type="button" autoFocus className="btn btn-secondary" disabled={busy} onClick={() => setModal(null)}>
                Cancel
              </button>
              {modal === 'delete' && <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void deleteConfirmed()}>{busy ? 'Deleting...' : 'Delete task'}</button>}
              {modal === 'conflict' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void reloadLatest()}>Reload latest</button>}
            </div>
          </section>
        </div>
      )}
    </dialog>
  )
}
