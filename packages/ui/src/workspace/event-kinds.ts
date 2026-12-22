/**
 * What an Event Center event is (`events.ts` gathers them): its kinds in the order their sections
 * show, each kind's section, tone and whether it wants the person, and where a row leads. Apart
 * from the gathering so each source of events (`terminal-events.ts`) can name them. Pure.
 */
import type { SessionId } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'

/** What an event is, in the order its sections are shown: what wants the person first. */
export const EVENT_KINDS = [
  'ask',
  'waiting',
  'said',
  'failed',
  'command',
  'finished',
  'update',
  'unupdated',
  'working',
] as const
export type EventKind = (typeof EVENT_KINDS)[number]

/** The colour of an event's dot: the window's own tones, named. */
type EventTone = 'warn' | 'error' | 'info' | 'ok' | 'quiet'

interface Look {
  /** The heading of its section. */
  readonly section: string
  readonly tone: EventTone
  /** It wants the person: the bell's dot shows for it. What ended well is listed quietly. */
  readonly urgent: boolean
}

export const LOOKS: { readonly [K in EventKind]: Look } = {
  ask: { section: 'The Agent Asks You', tone: 'warn', urgent: true },
  waiting: { section: 'Waiting for You', tone: 'warn', urgent: true },
  said: { section: 'Programs Say', tone: 'warn', urgent: true },
  failed: { section: 'Programs Ended', tone: 'error', urgent: true },
  command: { section: 'Commands Finished', tone: 'info', urgent: true },
  finished: { section: 'Programs Finished', tone: 'ok', urgent: false },
  update: { section: 'Updates', tone: 'ok', urgent: false },
  unupdated: { section: 'Updates Failed', tone: 'error', urgent: false },
  working: { section: 'In Progress', tone: 'quiet', urgent: false },
}

/** What an event's row brings in front (a chat, a terminal, localixd's panel, Settings), or the
 *  one thing it does: the app restarted into its update that is ready. */
export type EventLead =
  | { readonly to: 'chat'; readonly id: SessionId }
  | { readonly to: 'terminal'; readonly id: string }
  | { readonly to: 'daemon' }
  /** The devices asking to join the account: their question shown again. */
  | { readonly to: 'joins' }
  | { readonly to: 'settings' }
  | { readonly to: 'restart' }

export interface WindowEvent {
  /** One per thing and what it says, so the same thing saying something new is a new event. */
  readonly key: string
  readonly kind: EventKind
  /** What it is about: a chat's title, a terminal's name, the work. */
  readonly title: string
  /** What it says of it, and where. */
  readonly detail: string
  readonly lead: EventLead
}

/** What a chat tells: its question open to the person, or its finished reply. */
const CHAT_NEWS = ['ask', 'reply'] as const
type ChatNews = (typeof CHAT_NEWS)[number]

/** The key of what chat `id` tells, which the shells keep with its notice. */
export const chatKey = (id: string, news: ChatNews): string => `chat:${id}:${news}`

/** The chat a key is about and what it tells; null for any other key. */
export function readChatKey(
  key: string,
): { readonly id: SessionId; readonly news: ChatNews } | null {
  const news = CHAT_NEWS.find((each) => key.endsWith(`:${each}`))
  if (news === undefined || !key.startsWith('chat:')) return null
  const id = sessionId(key.slice('chat:'.length, -(news.length + 1)))
  return id === null ? null : { id, news }
}
