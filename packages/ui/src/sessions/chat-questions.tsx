/**
 * The two questions about a chat, each in the ui's one dialog over the page: its new title (the
 * field holds the one it has, Save sends `session.rename`), and whether to delete it
 * (`session.delete`; the page leaves for a new chat when the chat deleted is the one shown).
 * Cancel leaves the chat as it was. The phone's chat menu and the web's session list ask them.
 */
import type { SessionId } from '@localix-code/contracts'

import type { DialogProps } from '../controls/dialog.tsx'
import { Dialog } from '../controls/dialog.tsx'
import type { PageStore } from '../page/store.ts'
import { useNewWork } from '../workspace/new-work.ts'
import { chatOf } from '../workspace/route.ts'

const KINDS = ['rename', 'delete'] as const
type Kind = (typeof KINDS)[number]

/** A session a question is about. */
export interface AskedChat {
  readonly id: SessionId
  readonly title: string
}

/** Which question is open, about which session. */
export type ChatQuestion = { readonly kind: Kind; readonly chat: AskedChat } | null

export interface ChatQuestionsProps {
  readonly store: PageStore
  readonly question: ChatQuestion
  readonly close: () => void
}

interface Asked {
  readonly store: PageStore
  readonly chat: AskedChat
  readonly close: () => void
  readonly removed?: ((session: string) => void) | undefined
}

type Question = Omit<DialogProps, 'open' | 'onClose'>

/** Whether the page shows `id` now. */
const showing = (store: PageStore, id: SessionId): boolean => chatOf(store.snapshot().route) === id

/** Each question's words and what its act does. */
const QUESTIONS: { readonly [K in Kind]: (asked: Asked) => Question } = {
  rename: ({ store, chat, close }) => ({
    tone: 'neutral',
    icon: 'edit',
    title: 'Rename session',
    detail: 'The title the list of sessions shows.',
    yes: 'Save',
    field: { label: 'Title', value: chat.title, maxLength: 120 },
    onYes: (given) => {
      if (given) store.host.post({ type: 'session.rename', id: chat.id, title: given })
      close()
    },
  }),
  delete: ({ store, chat, close, removed }) => ({
    tone: 'danger',
    icon: 'trash',
    title: 'Delete this session?',
    detail: `“${chat.title}” leaves the list of sessions on this computer.`,
    yes: 'Delete',
    onYes: () => {
      const shown = showing(store, chat.id)
      store.host.post({ type: 'session.delete', id: chat.id })
      removed?.(chat.id)
      close()
      if (shown) store.host.navigate({ kind: 'home' })
    },
  }),
}

export function ChatQuestions({ store, question, close }: ChatQuestionsProps) {
  const newWork = useNewWork()
  if (question === null) return <Dialog {...CLOSED} onClose={close} />
  const asked = QUESTIONS[question.kind]({
    store,
    chat: question.chat,
    close,
    removed: newWork?.removed,
  })
  return <Dialog key={question.kind} open {...asked} onClose={close} />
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
