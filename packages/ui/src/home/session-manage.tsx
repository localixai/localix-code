/**
 * What a person does to a chat from its row in the list: rename it in place (a double click on
 * its title, or Rename in its menu; Return keeps the new title, Escape or no words keeps the one
 * it had) and delete it (Delete… asks first, in the ui's one dialog). The menu is the row's "…",
 * shown where the row is pointed at, and a long press on a touch screen. A list given no
 * `SessionManage` draws its rows without either.
 */
import type { SessionRow as Row } from '@localix-code/contracts'
import { useRef, useState } from 'react'

import { Menu } from '../controls/menu.tsx'
import { Icon } from '../icons/icon.tsx'
import type { PageStore } from '../page/store.ts'
import type { ChatQuestion } from '../sessions/chat-questions.tsx'
import { ChatQuestions } from '../sessions/chat-questions.tsx'

export interface SessionManage {
  readonly rename: (row: Row, title: string) => void
  readonly remove: (row: Row) => void
  /** Ends the chat's turn at work (`cancel`), as its Stop does. */
  readonly stop: (row: Row) => void
}

const MENU = [
  { id: 'rename', label: 'Rename' },
  { id: 'delete', label: 'Delete…', danger: true, divided: true },
] as const

const titleOf = (row: Row): string => row.title.trim() || 'Untitled session'

/** The row's "…" and its menu; `rename` starts the field in the row. */
export function SessionMenu(props: {
  readonly row: Row
  readonly manage: SessionManage
  readonly rename: () => void
}) {
  const { row, manage, rename } = props
  const label = `Actions for ${titleOf(row)}`
  return (
    <Menu
      label={label}
      entries={MENU}
      pick={(entry) => (entry.id === 'rename' ? rename() : manage.remove(row))}
      align="end"
      fixed
      className="lx-row-menu-slot"
      trigger={(trigger) => (
        <button
          type="button"
          className="lx-icon-button lx-icon-button-sm lx-row-menu"
          data-session-menu
          aria-label={label}
          {...trigger}
        >
          <Icon name="dots" />
        </button>
      )}
    />
  )
}

/** The title's field, in the row: Return keeps what is typed, Escape and leaving empty do not. */
export function RenameField(props: {
  readonly row: Row
  readonly done: (title: string | null) => void
}) {
  const { row } = props
  // The field answers once: leaving it as it goes (Return, Escape) is no second answer.
  const answered = useRef(false)
  const done = (title: string | null) => {
    if (answered.current) return
    answered.current = true
    props.done(title)
  }
  const keep = (typed: string) => {
    const title = typed.trim()
    done(title === '' || title === row.title.trim() ? null : title)
  }
  return (
    <input
      // A field the person asked for takes the keys at once.
      // oxlint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
      className="lx-input lx-row-rename"
      aria-label={`New title of ${titleOf(row)}`}
      defaultValue={row.title.trim()}
      maxLength={120}
      spellCheck={false}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') keep(event.currentTarget.value)
        else if (event.key === 'Escape') done(null)
      }}
      onBlur={(event) => keep(event.currentTarget.value)}
    />
  )
}

/**
 * A list's hands on its chats through the page's host: a rename is sent as it is kept, a delete
 * asks first. `questions` is the dialog to draw beside the list.
 */
export function useSessionManage(store: PageStore) {
  const [question, setQuestion] = useState<ChatQuestion>(null)
  const manage: SessionManage = {
    rename: (row, title) => store.host.post({ type: 'session.rename', id: row.id, title }),
    remove: (row) => setQuestion({ kind: 'delete', chat: { id: row.id, title: titleOf(row) } }),
    stop: (row) => store.host.post({ type: 'cancel', session: row.id }),
  }
  const questions = (
    <ChatQuestions store={store} question={question} close={() => setQuestion(null)} />
  )
  return { manage, questions }
}
