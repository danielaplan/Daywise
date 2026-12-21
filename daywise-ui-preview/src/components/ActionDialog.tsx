import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import Icon, { type IconName } from './Icons'
import './ActionDialog.css'

type Options = {
  title: string
  message?: string
  icon: IconName
  action: string
  cancel?: string
  destructive?: boolean
  initialName?: string
  expiresAt?: number
}

type Request = Options & { resolve: (value: string | null) => void }
const DialogContext = createContext<((options: Options) => Promise<string | null>) | null>(null)

export function useActionDialog() {
  const ask = useContext(DialogContext)
  if (!ask) throw new Error('Missing ActionDialogProvider')
  return {
    confirm: async (options: Options) => (await ask(options)) !== null,
    listName: (name?: string) => ask({
      title: name === undefined ? 'Create a list' : 'Rename list',
      icon: 'folder',
      initialName: name ?? '',
      action: name === undefined ? 'Create list' : 'Save changes',
    }),
  }
}

export function ActionDialogProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null)
  const pending = useRef<Request | null>(null)
  const ask = useCallback((options: Options) => new Promise<string | null>(resolve => {
    if (pending.current) return resolve(null)
    pending.current = { ...options, resolve }
    setRequest(pending.current)
  }), [])
  useLayoutEffect(() => () => {
    pending.current?.resolve(null)
    pending.current = null
  }, [])
  const finish = useCallback((value: string | null) => {
    const current = pending.current
    if (!current) return
    pending.current = null
    setRequest(null)
    current.resolve(value)
  }, [])

  return <DialogContext.Provider value={ask}>
    {children}
    {request && <ActionDialog request={request} finish={finish} />}
  </DialogContext.Provider>
}

function ActionDialog({ request, finish }: { request: Request; finish: Request['resolve'] }) {
  const ref = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const { title, icon, message, initialName, cancel, action, destructive, expiresAt } = request

  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    field.current?.focus()
    field.current?.select()
    const timeout = expiresAt === undefined ? undefined :
      window.setTimeout(() => finish(null), Math.max(0, expiresAt - Date.now()))
    return () => {
      window.clearTimeout(timeout)
      dialog.close()
    }
  }, [expiresAt, finish])

  return (
    <dialog ref={ref} className="action-dialog" aria-modal="true"
      aria-labelledby="action-title" aria-describedby={message ? 'action-description' : undefined}
      onCancel={event => { event.preventDefault(); finish(null) }}
      onKeyDown={event => event.stopPropagation()}
      onClick={event => { if (event.target === ref.current) finish(null) }}>
      <form onSubmit={event => {
        event.preventDefault()
        const value = field.current?.value.trim()
        if (value !== undefined && (!value || value.length > 80)) {
          setError('Enter a list name between 1 and 80 characters.')
          field.current?.focus()
          return
        }
        finish(value ?? '')
      }}>
        <div className="action-symbol"><Icon name={icon} size={24} /></div>
        <h2 id="action-title">{title}</h2>
        {message && <p id="action-description">{message}</p>}
        {initialName !== undefined && <div className="action-field">
          <label htmlFor="action-name">List name</label>
          <input id="action-name" ref={field} defaultValue={initialName} autoComplete="off"
            aria-required="true" aria-invalid={!!error} aria-describedby="action-help"
            onChange={() => setError('')} />
          <small id="action-help" aria-live="polite">{error || 'Up to 80 characters'}</small>
        </div>}
        <div className="action-buttons">
          <button type="button" onClick={() => finish(null)}>{cancel ?? 'Cancel'}</button>
          <button type="submit" className={destructive ? 'is-danger' : ''}>{action}</button>
        </div>
      </form>
    </dialog>
  )
}
