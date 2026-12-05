/**
 * The chat menu's two questions, each in the ui's one dialog over the chat: the chat's new title
 * (the field holds the one it has, Save sends `session.rename`), and whether to delete it
 * (`session.delete`, then a new chat). Cancel leaves the chat as it was.
 */
import type { SessionId } from '@localix-code/contracts'
import type { DialogProps, PageStore } from '@localix-code/ui'
import { Dialog } from '@localix-code/ui'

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

interface Asked {
  readonly store: PageStore
  readonly id: SessionId
  readonly title: string
  readonly close: () => void
}

type Question = Omit<DialogProps, 'open' | 'onClose'>

/** Each question's words and what its act does. */
const QUESTIONS: { readonly [K in Kind]: (asked: Asked) => Question } = {
  rename: ({ store, id, title, close }) => ({
    tone: 'neutral',
    icon: 'edit',
    title: 'Rename chat',
    detail: 'The title the list of chats shows.',
    yes: 'Save',
    field: { label: 'Title', value: title, maxLength: 120 },
    onYes: (given) => {
      if (given) store.host.post({ type: 'session.rename', id, title: given })
      close()
    },
  }),
  delete: ({ store, id, title, close }) => ({
    tone: 'danger',
    icon: 'trash',
    title: 'Delete this chat?',
    detail: `“${title}” leaves the list of chats on this server.`,
    yes: 'Delete',
    onYes: () => {
      store.host.post({ type: 'session.delete', id })
      store.host.navigate({ kind: 'home' })
      close()
    },
  }),
}

export function ChatSheets({ store, question, close }: ChatSheetsProps) {
  const asked =
    question === null
      ? null
      : QUESTIONS[question.kind]({
          store,
          id: question.chat.id,
          title: question.chat.title,
          close,
        })
  if (asked === null) return <Dialog {...CLOSED} onClose={close} />
  return <Dialog key={question?.kind} open {...asked} onClose={close} />
}

/** A dialog closed: it tells the host's layers it closed, and draws nothing. */
const CLOSED: Omit<DialogProps, 'onClose'> = {
  open: false,
  tone: 'neutral',
  icon: 'edit',
  title: '',
  detail: '',
  yes: '',
  onYes: () => undefined,
}
