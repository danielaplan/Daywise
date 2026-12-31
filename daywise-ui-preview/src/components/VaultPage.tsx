import { useCompactPortrait } from '../usePhone'
import Icon from './Icons'
import Modal from './Modal'
import { useActionDialog } from './ActionDialog'
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { neon } from '../lib/neon'
import {
  useLeaveGuard,
  useResumeRefresh,
} from '../lib/workspaceSync'
import './VaultPage.css'

type VaultNote = {
  id: string
  title: string
  content: string
  version: number
  created_at: string
  updated_at: string
}

type Draft = { title: string; content: string }

type Notice = { kind: 'success' | 'error' | 'info'; text: string } | null

const emptyDraft: Draft = { title: '', content: '' }

function formatUpdated(value: string, timezone: string) {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: timezone,
  }).format(parsed)
}

function preview(content: string) {
  const compact = content.replace(/\s+/g, ' ').trim()
  return compact || 'No additional content'
}

function sortNotes(notes: VaultNote[]) {
  return [...notes].sort((a, b) => {
    const left = Date.parse(a.updated_at) || 0
    const right = Date.parse(b.updated_at) || 0
    return right - left
  })
}

async function getNotes(): Promise<VaultNote[]> {
  const { data, error } = await neon
    .from('vault_notes')
    .select('id,title,content,version,created_at,updated_at')

  if (error) throw new Error(error.message)
  return sortNotes((data ?? []) as VaultNote[])
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'An unexpected error occurred.'
}

export default function VaultPage({
  timezone = 'UTC',
}: {
  timezone?: string
}) {
  const { confirm } = useActionDialog()
  const [notes, setNotes] = useState<VaultNote[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const portrait = useCompactPortrait()
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [creating, setCreating] = useState(false)
  const [search, setSearch] = useState('')
  const [mobileView, setMobileView] = useState<'list' | 'editor'>('list')
  const vaultRef = useRef<HTMLElement>(null)
  const previousView = useRef(mobileView)

  useEffect(() => {
    if (previousView.current === mobileView) return
    previousView.current = mobileView

    const root = vaultRef.current
    if (!root) return

    const back = root.querySelector<HTMLButtonElement>('.dw-vault__back')
    if (!back || getComputedStyle(back).display === 'none') {
      if (mobileView === 'editor') return
    }

    if (mobileView === 'editor') {
      back?.focus()
    } else {
      const list = root.querySelector<HTMLElement>('.dw-vault__listpane')
      if (!list) return
      const selectedNote = list.querySelector<HTMLButtonElement>('.dw-vault__noteitem.is-selected')
      const searchInput = list.querySelector<HTMLInputElement>('input')
      ;(selectedNote ?? searchInput)?.focus()
    }
  }, [mobileView])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const [showDelete, setShowDelete] = useState(false)
  const [showConflict, setShowConflict] = useState(false)
  const [recoveryRequired, setRecoveryRequired] = useState(false)

  const selected = notes.find((note) => note.id === selectedId) ?? null
  const dirty = creating
    ? draft.title.length > 0 || draft.content.length > 0
    : selected !== null &&
      (draft.title !== selected.title || draft.content !== selected.content)

  useLeaveGuard('Vault note', dirty, busy)

  const filteredNotes = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return query
      ? notes.filter((note) =>
          `${note.title}\n${note.content}`.toLocaleLowerCase().includes(query),
        )
      : notes
  }, [notes, search])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const rows = await getNotes()
        if (cancelled) return
        setNotes(rows)
        const first = rows[0] ?? null
        setSelectedId(first?.id ?? null)
        setDraft(first ? { title: first.title, content: first.content } : emptyDraft)
        setCreating(first === null)
      } catch (error) {
        if (!cancelled) setNotice({ kind: 'error', text: errorMessage(error) })
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [])

  function allowDiscard() {
    return !dirty || confirm({
      title: 'Discard note changes?', message: 'Your unsaved edits to this note will be lost.',
      icon: 'alert', cancel: 'Keep editing', action: 'Discard changes', destructive: true,
    })
  }

  async function chooseNote(note: VaultNote) {
    if (busy || loading) return
    if (note.id === selectedId && !creating) {
      setMobileView('editor')
      return
    }
    if (!await allowDiscard()) return
    setSelectedId(note.id)
    setDraft({ title: note.title, content: note.content })
    setCreating(false)
    setNotice(null)
    setMobileView('editor')
  }

  async function startNew() {
    if (busy || loading) return
    if (!await allowDiscard()) return
    setCreating(true)
    setSelectedId(null)
    setDraft(emptyDraft)
    setNotice(null)
    setMobileView('editor')
  }

  async function backToList() {
    if (busy || loading) return
    if (!await allowDiscard()) return

    setDraft(
      selected
        ? { title: selected.title, content: selected.content }
        : emptyDraft,
    )

    setMobileView('list')
    setNotice(null)
  }

  // Re-read only through the owner-scoped Data API SELECT policy.
  // Passing a preferred id retains selection after creation or editing.
  async function refreshNotes(preferredId: string | null = selectedId) {
    const rows = await getNotes()
    setNotes(rows)
    const target = rows.find((note) => note.id === preferredId) ?? rows[0] ?? null
    setSelectedId(target?.id ?? null)
    setDraft(target ? { title: target.title, content: target.content } : emptyDraft)
    setCreating(target === null)
    return target
  }

  async function refreshSavedNotes(manual = false) {
    if (busy || loading) return

    if (!manual) {
      if (
        dirty ||
        recoveryRequired ||
        showDelete ||
        showConflict ||
        (creating && notes.length > 0)
      ) {
        return
      }
    }

    if (manual && !await allowDiscard()) return

    setBusy(true)

    try {
      await refreshNotes()
      setRecoveryRequired(false)
      setShowDelete(false)
      setShowConflict(false)

      if (manual) {
        setNotice({
          kind: 'success',
          text: 'Latest notes loaded.',
        })
      }
    } catch (error) {
      setNotice({
        kind: 'error',
        text: errorMessage(error),
      })
    } finally {
      setBusy(false)
    }
  }

  useResumeRefresh(() => {
    void refreshSavedNotes()
  })

  async function saveNote() {
    if (busy || loading || recoveryRequired) return

    const title = draft.title.trim()
    if (title.length < 1 || title.length > 200) {
      setNotice({ kind: 'error', text: 'Add a title between 1 and 200 characters.' })
      return
    }
    if (draft.content.length > 20000) {
      setNotice({ kind: 'error', text: 'Note content cannot exceed 20,000 characters.' })
      return
    }
    if (!creating && !selected) return

    setBusy(true)
    setNotice(null)

    let mutationAccepted = false

    try {
      if (creating) {
        const { data, error } = await neon.rpc('create_vault_note', {
          p_title: title,
          p_content: draft.content,
        })
        if (error) throw new Error(error.message)
        mutationAccepted = true
        if (typeof data !== 'string') throw new Error('The server returned an invalid note ID.')
        const saved = await refreshNotes(data)
        if (!saved || saved.id !== data) throw new Error('Created note could not be read back.')
        setNotice({ kind: 'success', text: 'Note created successfully.' })
      } else if (selected) {
        const expectedVersion = selected.version
        const { data, error } = await neon.rpc('update_vault_note', {
          p_note_id: selected.id,
          p_expected_version: expectedVersion,
          p_title: title,
          p_content: draft.content,
        })
        if (error) {
          if (error.message.includes('Note changed or unavailable')) {
            setShowConflict(true)
            return
          }
          throw new Error(error.message)
        }
        mutationAccepted = true
        const saved = await refreshNotes(selected.id)
        if (!saved || saved.version !== expectedVersion + 1 || Number(data) !== saved.version) {
          throw new Error('The server response could not be verified. Reload the note.')
        }
        setNotice({ kind: 'success', text: 'Changes saved.' })
      }
    } catch (error) {
      setRecoveryRequired(true)
      setNotice({
        kind: 'error',
        text:
          (mutationAccepted
            ? 'The save was accepted, but verification failed. '
            : 'Unable to confirm the save. ') +
          'Copy your draft if needed. Reload notes and check the saved records before trying again. ' +
          errorMessage(error),
      })
    } finally {
      setBusy(false)
    }
  }

  async function reloadLatest() {
    setBusy(true)
    setNotice(null)
    try {
      const priorId = selectedId
      const saved = await refreshNotes(priorId)
      setShowConflict(false)
      setNotice({
        kind: 'info',
        text: saved?.id === priorId
          ? 'Latest version loaded. Your unsaved changes were discarded.'
          : 'That note is no longer available. The note list was refreshed.',
      })
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  async function deleteNote() {
    if (!selected || busy) return
    const id = selected.id
    const expectedVersion = selected.version
    setBusy(true)
    setNotice(null)
    try {
      const { data, error } = await neon.rpc('delete_vault_note', {
        p_note_id: id,
        p_expected_version: expectedVersion,
      })
      if (error) {
        if (error.message.includes('Note changed or unavailable')) {
          setShowDelete(false)
          setShowConflict(true)
          return
        }
        throw new Error(error.message)
      }
      if (data !== id) throw new Error('Unexpected deletion response. Reload your notes.')
      await refreshNotes(null)
      setShowDelete(false)
      setNotice({ kind: 'success', text: 'Note permanently deleted.' })
      setMobileView('list')
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section ref={vaultRef} className={`dw-vault dw-vault--${mobileView}`} aria-label="Vault notes">
      <div className="dw-vault__intro">
        <h1>Vault</h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="dw-vault__secondary"
            disabled={busy || loading}
            onClick={() => void refreshSavedNotes(true)}
          >
            Reload notes
          </button>

          <button
            type="button"
            className="dw-vault__primary"
            disabled={busy || loading}
            onClick={startNew}
          >
            <Icon name="plus" size={18} />
            {' New note'}
          </button>
        </div>
      </div>

      {notice && (
        <div className={`dw-vault__notice dw-vault__notice--${notice.kind}`} role="status">
          <span>{notice.text}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setNotice(null)}><Icon name="x" size={16} /></button>
        </div>
      )}

      <div className="dw-vault__workspace">
        <section className="dw-vault__listpane" aria-label="Saved notes">
          <div className="dw-vault__listhead">
            <div>
              <h2>Your notes</h2>
              <span>{notes.length} {notes.length === 1 ? 'note' : 'notes'}</span>
            </div>
          </div>
          <label className="dw-vault__search">
            <Icon name="search" size={18} />
            <input
              aria-label="Search notes"
              value={search}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setSearch(event.target.value)}
              placeholder="Search your notes..."
            />
          </label>

          {loading ? (
            <div className="dw-vault__placeholder" role="status">Loading your notes…</div>
          ) : filteredNotes.length ? (
            <div className="dw-vault__listitems">
              {filteredNotes.map((note) => (
                <button
                  className={`dw-vault__noteitem ${!creating && selectedId === note.id ? 'is-selected' : ''}`}
                  type="button"
                  key={note.id}
                  aria-pressed={!creating && selectedId === note.id}
                  onClick={() => chooseNote(note)}
                >
                  <div className="dw-vault__noteitemtop">
                    <strong>{note.title}</strong>
                    <span>{formatUpdated(note.updated_at, timezone)}</span>
                  </div>
                  <p>{preview(note.content)}</p>
                </button>
              ))}
            </div>
          ) : (
            <div className="dw-vault__placeholder">
              <div className="dw-vault__placeholdericon" aria-hidden="true"><Icon name="sparkle" size={24} /></div>
              <strong>{search ? 'No matching notes' : 'No notes yet'}</strong>
              <p>{search ? 'Try another search term.' : 'Choose New note to start writing.'}</p>
              {search && <button className="dw-vault__secondary" onClick={() => setSearch('')}>Clear search</button>}
            </div>
          )}
          <div className="dw-vault__privacy"><Icon name="shield" size={16} /> Private to your account</div>
        </section>

        <div className="dw-vault__editorpane">
          <div className="dw-vault__editorhead">
            <button type="button" className="dw-vault__back" onClick={backToList} aria-label="Back to notes"><Icon name="chevron-right" size={16} style={{ transform: "rotate(180deg)" }} /> <span>All notes</span></button>
            <div className="dw-vault__editorlabel">
              {creating ? 'NEW NOTE' : selected ? `UPDATED ${formatUpdated(selected.updated_at, timezone).toUpperCase()}` : 'YOUR NOTES'}
            </div>
            <div className="dw-vault__actions">
              {!creating && selected && (
                <button type="button" className="dw-vault__delete" onClick={() => setShowDelete(true)} disabled={busy}>Delete</button>
              )}
              <button type="button" className="dw-vault__primary" onClick={() => void saveNote()} disabled={busy || recoveryRequired || !dirty || !draft.title.trim()}>
                {busy ? 'Saving…' : creating ? 'Create note' : 'Save changes'}
              </button>
            </div>
          </div>

          <div className="dw-vault__editorbody">
            <div className="dw-vault__editorhint">
              <Icon name="sparkle" size={20} /> A little space to think clearly
            </div>
            {portrait ? (
              <textarea
                className="dw-vault__titleinput"
                aria-label="Note title"
                required placeholder="Note title *"
                value={draft.title}
                rows={1}
                maxLength={200}
                disabled={busy}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault()
                }}
                onChange={event => {
                  const title = event.target.value.replace(/[\r\n]+/g, ' ')
                  setDraft(current => ({ ...current, title }))
                }}
              />
            ) : (
            <input
              className="dw-vault__titleinput"
              aria-label="Note title"
              required placeholder="Note title *"
              value={draft.title}
              maxLength={200}
              disabled={busy}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setDraft((current) => ({ ...current, title: event.target.value }))}
            />
            )}
            <textarea
              aria-label="Note content"
              className="dw-vault__contentinput"
              placeholder="Start writing your thoughts here…"
              value={draft.content}
              maxLength={20000}
              disabled={busy}
              onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setDraft((current) => ({ ...current, content: event.target.value }))}
            />
          </div>
          <div className="dw-vault__editorfoot">
            <span>{dirty ? '● Unsaved changes' : creating ? 'New note' : 'All changes saved'}</span>
            <span>{draft.content.length.toLocaleString()} / 20,000 characters</span>
          </div>
        </div>
      </div>

      {showDelete && selected && (
        <Modal titleId="dw-vault-delete-title" onCancel={() => { if (!busy) setShowDelete(false) }}>
          <div className="dw-vault__overlay">
          <div className="dw-vault__dialog">
            <div className="dw-vault__dialogicon" aria-hidden="true">!</div>
            <h2 id="dw-vault-delete-title">Delete this note?</h2>
            <p><strong>{selected.title}</strong> will be permanently deleted. This cannot be undone.</p>
            <div className="dw-vault__dialogactions">
              <button className="dw-vault__secondary" type="button" disabled={busy} onClick={() => setShowDelete(false)}>Cancel</button>
              <button className="dw-vault__danger" type="button" disabled={busy} onClick={() => void deleteNote()}>{busy ? 'Deleting…' : 'Delete permanently'}</button>
            </div>
          </div>
          </div>
        </Modal>
      )}

      {showConflict && (
        <Modal titleId="dw-vault-conflict-title" onCancel={() => { if (!busy) setShowConflict(false) }}>
          <div className="dw-vault__overlay">
          <div className="dw-vault__dialog">
            <div className="dw-vault__dialogicon" aria-hidden="true"><Icon name="refresh" /></div>
            <h2 id="dw-vault-conflict-title">This note changed elsewhere</h2>
            <p>Another session may have updated or deleted it. Your older version was not saved. Reloading will discard the edits currently in this editor.</p>
            <div className="dw-vault__dialogactions">
              <button className="dw-vault__secondary" type="button" disabled={busy} onClick={() => setShowConflict(false)}>Keep editing</button>
              <button className="dw-vault__primary" type="button" disabled={busy} onClick={() => void reloadLatest()}>{busy ? 'Reloading…' : 'Reload latest'}</button>
            </div>
          </div>
          </div>
        </Modal>
      )}
    </section>
  )
}
