/**
 * The chat menu's two questions, each a sheet from the bottom: the chat's new title (the field
 * holds the one it has, Save sends `session.rename`), and whether to delete it (`session.delete`,
 * then a new chat). The sheet's close leaves the chat as it was.
 */
import type { SessionId } from '@localix-code/contracts'
import type { PageStore } from '@localix-code/ui'
import type { FormEvent, ReactNode } from 'react'
import { useEffect, useState } from 'react'

import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'
import type { OpenChat } from './top-bar.tsx'

const KINDS = ['rename', 'delete'] as const
type Kind = (typeof KINDS)[number]

/** Which question is open, about which chat. */
export type ChatQuestion = { readonly kind: Kind; readonly chat: OpenChat } | null

export interface ChatSheetsProps {
  readonly store: PageStore
  readonly question: ChatQuestion
  readonly close: () => void
}

function Rename(props: { readonly title: string; readonly save: (title: string) => void }) {
  const [title, setTitle] = useState(props.title)
  useEffect(() => setTitle(props.title), [props.title])
  const submit = (event: FormEvent): void => {
    event.preventDefault()
    const given = title.trim()
    if (given !== '') props.save(given)
  }
  return (
    <form className="flex flex-col gap-4 px-4 pt-1 pb-6" onSubmit={submit}>
      <input
        className="lx-input"
        aria-label="Title"
        value={title}
        autoCapitalize="sentences"
        spellCheck={false}
        onChange={(event) => setTitle(event.target.value)}
      />
      <button type="submit" className="phone-primary" disabled={title.trim() === ''}>
        Save
      </button>
    </form>
  )
}

function Delete(props: { readonly title: string; readonly remove: () => void }) {
  return (
    <div className="flex flex-col gap-4 px-4 pt-1 pb-6">
      <p className="m-0 text-[15px] text-muted-foreground">
        “{props.title}” leaves the list of chats on this server.
      </p>
      <button type="button" className="phone-primary phone-danger" onClick={props.remove}>
        Delete chat
      </button>
    </div>
  )
}

interface Asked {
  readonly store: PageStore
  readonly id: SessionId
  readonly title: string
  readonly close: () => void
}

/** Each question's heading and its body. */
const QUESTIONS: {
  readonly [K in Kind]: { readonly heading: string; readonly body: (asked: Asked) => ReactNode }
} = {
  rename: {
    heading: 'Rename chat',
    body: ({ store, id, title, close }) => (
      <Rename
        title={title}
        save={(given) => {
          store.host.post({ type: 'session.rename', id, title: given })
          close()
        }}
      />
    ),
  },
  delete: {
    heading: 'Delete this chat?',
    body: ({ store, id, title, close }) => (
      <Delete
        title={title}
        remove={() => {
          store.host.post({ type: 'session.delete', id })
          store.host.navigate({ kind: 'home' })
          close()
        }}
      />
    ),
  },
}

export function ChatSheets({ store, question, close }: ChatSheetsProps) {
  const asked = question === null ? null : QUESTIONS[question.kind]
  return (
    <MobileDrawer
      open={question !== null}
      onOpenChange={(next) => (next ? undefined : close())}
      title={asked?.heading ?? ''}
      height="auto"
    >
      {question === null || asked === null
        ? null
        : asked.body({
            store,
            id: question.chat.id,
            title: question.chat.title,
            close,
          })}
    </MobileDrawer>
  )
}
