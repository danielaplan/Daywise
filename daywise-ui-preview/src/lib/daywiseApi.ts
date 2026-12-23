import { neon } from './neon'
import type { DaywiseList, DaywiseTask, TaskDraft } from '../types/daywise'

const taskColumns = 'id,title,description,status,priority,planned_date,due_date,list_id,completed_at,version,created_at,updated_at'

function throwIfError(error: { message: string } | null | undefined): void {
  if (error) throw new Error(error.message)
}

export async function loadWorkspace(isCurrent: () => boolean) {
  const [tasksResult, listsResult, settingsResult] = await Promise.all([
    neon.from('tasks').select(taskColumns),
    neon.from('task_lists').select('id,name,version'),
    neon.from('user_settings').select('timezone,week_starts_on').maybeSingle(),
  ])
  throwIfError(tasksResult.error)
  throwIfError(listsResult.error)
  throwIfError(settingsResult.error)
  type Preferences = { timezone: string; week_starts_on: number }
  let settings = settingsResult.data as Preferences | null
  if (!settings && isCurrent()) {
    let deviceTimezone = 'UTC'
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone
      if (detected) {
        new Intl.DateTimeFormat('en-US', { timeZone: detected }).format()
        deviceTimezone = detected
      }
    } catch {
      // Retain UTC when the browser cannot supply a valid timezone.
    }
    // Insert-only RPC: concurrent initialization cannot overwrite saved preferences.
    // Always re-read the authoritative row, including after an RPC error.
    try {
      await neon.rpc('initialize_user_settings', {
        p_timezone: deviceTimezone,
        p_week_starts_on: 1,
      })
    } catch {
      // A lost response may still mean the insert succeeded.
    }
    if (isCurrent()) {
      const latest = await neon.from('user_settings').select('timezone,week_starts_on').maybeSingle()
      throwIfError(latest.error)
      settings = latest.data as Preferences | null
    }
  }
  const weekStartsOn = Number(settings?.week_starts_on)
  return {
    tasks: (tasksResult.data ?? []) as DaywiseTask[],
    lists: (listsResult.data ?? []) as DaywiseList[],
    timezone: settings?.timezone ?? 'UTC',
    weekStartsOn: Number.isInteger(weekStartsOn) && weekStartsOn >= 1 && weekStartsOn <= 7 ? weekStartsOn : 1,
    hasSettings: Boolean(settings),
  }
}

export async function readTask(id: string): Promise<DaywiseTask | null> {
  const { data, error } = await neon.from('tasks').select(taskColumns).eq('id', id).maybeSingle()
  throwIfError(error)
  return (data as DaywiseTask | null) ?? null
}

export async function createTask(draft: TaskDraft): Promise<string> {
  const { data, error } = await neon.rpc('create_task', {
    p_title: draft.title.trim(),
    p_description: draft.description || null,
    p_priority: draft.priority,
    p_planned_date: draft.planned_date || null,
    p_due_date: draft.due_date || null,
    p_list_id: draft.list_id || null,
  })
  throwIfError(error)
  if (typeof data !== 'string') throw new Error('Unexpected task ID from database')
  return data
}

export async function saveTaskChanges(original: DaywiseTask, draft: TaskDraft): Promise<void> {
  const trimmedTitle = draft.title.trim()
  const changed =
    trimmedTitle !== original.title ||
    draft.description !== (original.description ?? '') ||
    draft.priority !== original.priority ||
    draft.planned_date !== (original.planned_date ?? '') ||
    draft.due_date !== (original.due_date ?? '') ||
    draft.list_id !== (original.list_id ?? '')

  if (!changed) return

  // One version-protected RPC: title and all details save together, or
  // the database rejects the entire operation. Migration 0010 required.
  const { error } = await neon.rpc('save_task_atomic', {
    p_task_id: original.id,
    p_expected_version: original.version,
    p_title: trimmedTitle,
    p_description: draft.description || null,
    p_priority: draft.priority,
    p_planned_date: draft.planned_date || null,
    p_due_date: draft.due_date || null,
    p_list_id: draft.list_id || null,
  })
  throwIfError(error)
}

export async function changeCompletion(task: DaywiseTask): Promise<void> {
  const functionName = task.status === 'open' ? 'complete_task' : 'reopen_task'
  const { error } = await neon.rpc(functionName, {
    p_task_id: task.id,
    p_expected_version: task.version,
  })
  throwIfError(error)
}

export async function moveToToday(task: DaywiseTask): Promise<void> {
  const { error } = await neon.rpc('move_task_to_today', {
    p_task_id: task.id,
    p_expected_version: task.version,
  })
  throwIfError(error)
}

export async function deleteTask(task: DaywiseTask): Promise<void> {
  const { error, data } = await neon.rpc('delete_task', {
    p_task_id: task.id,
    p_expected_version: task.version,
  })
  throwIfError(error)
  if (data !== task.id) throw new Error('Database returned an unexpected task identifier')
}

export async function createList(name: string): Promise<string> {
  const { error, data } = await neon.rpc('create_task_list', { p_name: name.trim() })
  throwIfError(error)
  if (typeof data !== 'string') throw new Error('Unexpected list ID from database')
  return data
}

export async function renameList(list: DaywiseList, newName: string): Promise<void> {
  const { error } = await neon.rpc('rename_task_list', {
    p_list_id: list.id, p_expected_version: list.version, p_new_name: newName.trim(),
  })
  throwIfError(error)
}

export async function deleteList(list: DaywiseList): Promise<void> {
  const { error } = await neon.rpc('delete_task_list', {
    p_list_id: list.id, p_expected_version: list.version,
  })
  throwIfError(error)
}
