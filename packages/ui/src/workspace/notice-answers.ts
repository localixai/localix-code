/**
 * The person's answer given on a system notice, with the window out of sight (docs/ui.md "Menus,
 * suggestions and notices"): an agent's permission allowed or denied, its question answered
 * (`notice-question.ts`), or a message sent back to a chat that finished. An answer names the
 * question by what it says, not by its number: numbers start over with each connection, so a phone
 * that slept and linked again would otherwise answer another question. Allow is offered only where
 * the notice shows the whole of what is allowed, every argument of the call; what is longer, or
 * came in part, is read in the chat. The page may be linking again as the answer comes, so it
 * waits, for a bounded time, for its chat; an answer whose question never came is told
 * (`unanswered`), and a message is kept in its chat's field: neither is lost in silence.
 */
import type { Answer, Ask, SessionId, SessionView, ViewState } from '@localix-code/contracts'

import { askWords, fileWords } from '../lib/ask-words.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import type { PageStore } from '../page/store.ts'
import { readChatKey } from './event-kinds.ts'
import type { NoticePick } from './notice-question.ts'
import { questionAnswer, questionOffer } from './notice-question.ts'
import type { Later } from './when-linked.ts'
import { afterWait, linked, until } from './when-linked.ts'

/** What a notice may let the person do; the shells draw each as the system's own button. */
export const NOTICE_ANSWERS = ['allow', 'refuse', 'pick', 'reply'] as const
export type NoticeAnswer = (typeof NOTICE_ANSWERS)[number]

/** A press on one of a notice's answers, as a shell tells it. */
export interface NoticePress {
  readonly key: string
  readonly answer: NoticeAnswer
  /** The question the notice showed (`AskOffer.ask`); null where it showed none. */
  readonly ask: string | null
  /** What the person wrote back, or the choice they picked; null for a press alone. */
  readonly text: string | null
}

/** What a notice says of a chat's question and lets the person answer. */
export interface AskOffer {
  readonly ask: string
  readonly body: string
  readonly answers: readonly NoticeAnswer[]
  /** The question's choices, a button each. */
  readonly picks?: readonly NoticePick[]
}

type PermissionAsk = Extract<Ask, { kind: 'permission' }>
type FormAsk = Extract<Ask, { kind: 'form' }>
type Choice = PermissionAsk['options'][number]['choice']

/** The most a notice shows whole on both systems, opened up: past it a command is cut. */
const WHOLE_CHARS = 240
const WHOLE_LINES = 5
/** The files a notice names; more are read in the chat. */
const WHOLE_FILES = 3

const permissionOf = (session: SessionView): PermissionAsk | null => {
  const first = session.asks[0]
  return first && 'options' in first ? first : null
}

const formOf = (session: SessionView): FormAsk | null => {
  const first = session.asks[0]
  return first && 'fields' in first ? first : null
}

const optionOf = (ask: PermissionAsk, choice: Choice): string | null =>
  ask.options.find((option) => option.choice === choice)?.id ?? null

/** The question's words, whole, and whether a notice shows all of what they allow. */
function wordsOf(session: SessionView, ask: PermissionAsk) {
  const { title, body: said, files, complete } = askWords(session, ask)
  const named = files.map((file) => fileWords(file, session.cwd))
  const about = [said, named.join(', ')].filter((line) => line !== '').join('\n')
  const body = about === '' ? title : `${title}\n${about}`
  const whole =
    complete &&
    about !== '' &&
    files.length <= WHOLE_FILES &&
    body.length <= WHOLE_CHARS &&
    body.split('\n').length <= WHOLE_LINES
  return { body, whole, id: `${ask.tool ?? ''}\n${named.join('\n')}\n${title}\n${said}` }
}

/** A question's words, its choices and whether it takes the person's own. */
function formOffer(ask: FormAsk): AskOffer | null {
  const { words, picks, ...said } = questionOffer(ask)
  if (said.body === '') return null
  const answers: readonly NoticeAnswer[] = [
    ...(picks.length > 0 ? (['pick'] as const) : []),
    ...(words ? (['reply'] as const) : []),
  ]
  return { ...said, answers, ...(picks.length > 0 ? { picks } : {}) }
}

/** What chat `id` asks, as a notice offers it; null when it asks nothing this page holds. */
export function askOffer(view: ViewState, id: SessionId): AskOffer | null {
  const session = view.open[id]
  const form = session ? formOf(session) : null
  if (form !== null) return formOffer(form)
  const ask = session ? permissionOf(session) : null
  if (!session || !ask) return null
  const words = wordsOf(session, ask)
  const allows = words.whole && optionOf(ask, 'allow_once') !== null
  return {
    ask: words.id,
    body: words.body,
    answers: allows ? ['allow', 'refuse'] : ['refuse'],
  }
}

export interface AnswerOptions {
  /** The person's answer reached nobody: what still waits is said again. */
  readonly unanswered?: () => void
  /** The answer is on its way (true), then given or let go (false): the page's connection is kept,
   *  and made now, for it. */
  readonly sending?: (on: boolean) => void
  /** Runs `run` once the wait is over, unless stopped: a test's clock. */
  readonly later?: Later
}

/** Chat `id` live on this page, asked for once when the page does not hold it; null until then. */
function chatWhenLive(store: PageStore, id: SessionId): () => SessionView | null {
  let asked = false
  return () => {
    const { view } = store.snapshot()
    if (!linked(view)) return null
    const session = view.open[id]
    if (session) return session.open === 'live' ? session : null
    if (!asked) store.host.post({ type: 'session.open', id })
    asked = true
    return null
  }
}

/** Keeps what the person wrote in the chat's field, on the screen or not. */
function keep(store: PageStore, id: SessionId, words: string): void {
  const text = words.trim()
  if (text !== '') store.host.signal({ type: 'insert', parts: [{ kind: 'text', text }], into: id })
}

/** Does `act` once the page can, the connection kept meanwhile; `late` when it never could. */
function onItsWay(
  store: PageStore,
  act: () => boolean,
  { late, options }: { readonly late: () => void; readonly options: AnswerOptions },
): void {
  const { sending, later = afterWait } = options
  sending?.(true)
  const done = () => {
    if (!act()) return false
    sending?.(false)
    return true
  }
  const missed = () => {
    sending?.(false)
    late()
  }
  until(store, done, missed, later)
}

function reply(store: PageStore, id: SessionId, press: NoticePress, options: AnswerOptions): void {
  const text = press.text?.trim() ?? ''
  if (text === '') return
  const live = chatWhenLive(store, id)
  const send = () => {
    if (live() === null) return false
    const parts = [{ kind: 'text', text }] as const
    store.host.post({ type: 'prompt', session: id, key: newPromptKey(), parts })
    return true
  }
  const late = () => {
    keep(store, id, text)
    options.unanswered?.()
  }
  onItsWay(store, send, { late, options })
}

const CHOICE: { readonly [A in Exclude<NoticeAnswer, 'pick' | 'reply'>]: Choice } = {
  allow: 'allow_once',
  refuse: 'reject_once',
}

/** What `press` answers to the question the chat asks now; null when it is not the one it read. */
type Given = (session: SessionView) => { readonly ask: Ask; readonly answer: Answer } | null

function permitted(press: NoticePress, choice: Choice): Given {
  return (session) => {
    const ask = permissionOf(session)
    if (!ask || wordsOf(session, ask).id !== press.ask) return null
    const option = optionOf(ask, choice)
    if (option !== null) return { ask, answer: { kind: 'option', option } }
    // A question with no single yes is never allowed from here; one with no single no is cancelled.
    return choice === 'allow_once' ? null : { ask, answer: { kind: 'cancel' } }
  }
}

function told(press: NoticePress, by: 'pick' | 'reply'): Given {
  return (session) => {
    const ask = formOf(session)
    if (!ask || questionOffer(ask).ask !== press.ask) return null
    const answer = questionAnswer(ask, by, press.text ?? '')
    return answer === null ? null : { ask, answer }
  }
}

function decide(
  store: PageStore,
  id: SessionId,
  given: Given,
  { late, options }: { readonly late: () => void; readonly options: AnswerOptions },
): void {
  const live = chatWhenLive(store, id)
  const answer = () => {
    const session = live()
    const now = session ? given(session) : null
    if (now === null) return false
    store.host.post({ type: 'answer', session: id, ask: now.ask.id, answer: now.answer })
    return true
  }
  onItsWay(store, answer, { late, options })
}

/** Does what the person pressed on a notice. */
export function answerNotice(
  store: PageStore,
  press: NoticePress,
  options: AnswerOptions = {},
): void {
  const id = readChatKey(press.key)?.id
  if (id === undefined) return
  // Words written back to a question answer it; to a finished chat they are the next message.
  if (press.answer === 'reply' && press.ask === null) return reply(store, id, press, options)
  const given =
    press.answer === 'pick' || press.answer === 'reply'
      ? told(press, press.answer)
      : permitted(press, CHOICE[press.answer])
  const late = () => {
    if (press.answer === 'reply') keep(store, id, press.text ?? '')
    options.unanswered?.()
  }
  decide(store, id, given, { late, options })
}
