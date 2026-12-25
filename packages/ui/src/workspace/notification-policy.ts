/**
 * What warrants a native system notification outside the window (macOS, Android, browser):
 * combines urgent Event Center events (`ask`, `waiting`, `said`, `failed`, `command`) with
 * turns' ends detected from session turn transitions (finished, or why one was cut short; one the
 * person stopped tells nothing), filtered by the person's notification setting (`all`, `waiting`,
 * `off`) and guarded against noise (baseline anti-storm, active-chat suppression, minimum turn
 * duration, per-session cooldown, and auto-retraction).
 * Pure stateful tracker with an injected clock so tests are deterministic.
 */
import type {
  NotificationMode,
  SessionId,
  SessionRow,
  TurnState,
  ViewState,
} from '@localix-code/contracts'

import { folderName } from '../lib/paths.ts'
import { sessionTitle, stopWords } from '../lib/session-facts.ts'
import type { EventKind, EventLead, WindowEvent } from './event-kinds.ts'
import { chatKey, readChatKey } from './event-kinds.ts'
import { eventsOf, LOOKS } from './events.ts'
import type { NoticeAnswer } from './notice-answers.ts'
import { askOffer } from './notice-answers.ts'
import type { NoticePick } from './notice-question.ts'
import { linked } from './when-linked.ts'

/** What kind of system notice this is, used by platforms for channels and grouping. */
const NOTICE_CATEGORIES = ['ask', 'reply', 'error', 'terminal', 'access'] as const
type NoticeCategory = (typeof NOTICE_CATEGORIES)[number]

/** One thing that waits for the person, as a system notice reads it. */
export interface WaitingNotice {
  readonly key: string
  readonly title: string
  readonly body: string
  readonly category?: NoticeCategory
  readonly group?: string
  /** What the person may answer on the notice itself; none where the shell draws no buttons. */
  readonly answers?: readonly NoticeAnswer[]
  /** The question's choices, a button each (`answers` has `pick`). */
  readonly picks?: readonly NoticePick[]
  /** The question it shows, given back with the answer (`notice-answers.ts`). */
  readonly ask?: string
}

/** One point-in-time snapshot of the page for notification evaluation. */
export interface NoticeSnapshot {
  readonly view: ViewState
  readonly activeSession: string | null
  readonly focused: boolean
  /** Whether the shell takes answers on its notices. */
  readonly answers?: boolean
}

/** Turns shorter than this are suppressed to avoid instant-reply noise. */
export const MIN_REPLY_MS = 3_000

/** Minimum spacing between reply notifications for the same session. */
export const COOLDOWN_MS = 8_000

/** The branded session id inside a reply notice key, or null for any other key. */
export function replySessionOf(key: string): SessionId | null {
  const chat = readChatKey(key)
  return chat?.news === 'reply' ? chat.id : null
}

const ACTIVE_TURN: { readonly [T in TurnState]: boolean } = {
  idle: false,
  running: true,
  waiting: true,
}

const ALLOWS_URGENT: { readonly [M in NotificationMode]: boolean } = {
  all: true,
  waiting: true,
  off: false,
}

const ALLOWS_REPLY: { readonly [M in NotificationMode]: boolean } = {
  all: true,
  waiting: false,
  off: false,
}

const KIND_CATEGORY: { readonly [K in EventKind]: NoticeCategory } = {
  ask: 'ask',
  waiting: 'access',
  said: 'terminal',
  failed: 'error',
  command: 'terminal',
  finished: 'terminal',
  update: 'access',
  unupdated: 'error',
  working: 'terminal',
}

type LeadGroup = {
  readonly [T in EventLead['to']]: (lead: Extract<EventLead, { readonly to: T }>) => string
}

const LEAD_GROUP: LeadGroup = {
  chat: (lead) => `chat:${lead.id}`,
  terminal: (lead) => `terminal:${lead.id}`,
  daemon: () => 'daemon',
  joins: () => 'access',
  settings: () => 'settings',
  restart: () => 'app',
}

/** An ask's notice with its question's own words and answers, where this page holds the question. */
function askedNotice(event: WindowEvent, view: ViewState): WaitingNotice {
  const notice = urgentNotice(event)
  const offer = event.lead.to === 'chat' ? askOffer(view, event.lead.id) : null
  return offer === null ? notice : { ...notice, ...offer }
}

const groupOf = (lead: EventLead): string =>
  (LEAD_GROUP[lead.to] as (lead: EventLead) => string)(lead)

function urgentNotice(event: WindowEvent): WaitingNotice {
  return {
    key: event.key,
    title: event.title,
    body: `${LOOKS[event.kind].section} · ${event.detail}`,
    category: KIND_CATEGORY[event.kind],
    group: groupOf(event.lead),
  }
}

/** Stop reasons of a turn the person stopped, on this device or another: no news to them. */
const STOPPED_BY_PERSON: ReadonlySet<string> = new Set(['cancelled'])
/** Stop reasons of a turn that failed; the chat's own notice says the agent's reason. */
const FAILED: ReadonlySet<string> = new Set(['error'])

/** A turn's end as a notice: finished, or why it was cut short, in the chat's own words. */
function replyNotice(row: SessionRow): WaitingNotice {
  const folder = folderName(row.cwd)
  const reason = row.stopReason ?? null
  const failed = reason !== null && FAILED.has(reason)
  const cut = failed ? 'Stopped with an error' : stopWords(reason)
  const said = cut ?? 'Finished replying'
  return {
    key: chatKey(row.id, 'reply'),
    title: cut === null ? row.title.trim() || 'Session finished' : sessionTitle(row),
    body: folder === '' ? said : `${said} · ${folder}`,
    category: failed ? 'error' : 'reply',
    group: `chat:${row.id}`,
  }
}

const REPLY: readonly NoticeAnswer[] = ['reply']

interface TurnRecord {
  readonly turn: TurnState
  readonly activeSince: number | null
  readonly fromBaseline: boolean
}

/** Tracks session turn transitions across snapshots to produce clean, spam-free system notices. */
export class NotificationTracker {
  private readonly now: () => number
  private baselined = false
  private readonly turns = new Map<string, TurnRecord>()
  private readonly pendingReplies = new Map<string, WaitingNotice>()
  private readonly lastNotified = new Map<string, number>()

  constructor(now: () => number = () => Date.now()) {
    this.now = now
  }

  /** Clears all baseline and pending reply state. */
  private reset(): void {
    this.baselined = false
    this.turns.clear()
    this.pendingReplies.clear()
    this.lastNotified.clear()
  }

  /** Evaluates the current snapshot and returns all active system notices to display. */
  update(snapshot: NoticeSnapshot): readonly WaitingNotice[] {
    const { view, activeSession, focused } = snapshot
    const mode = view.settings.notifications
    if (!linked(view)) {
      this.reset()
    } else if (!this.baselined) {
      this.baselined = true
      this.seedBaseline(view.sessions, this.now())
    } else {
      this.advanceSessions(view.sessions, activeSession, focused, ALLOWS_REPLY[mode])
    }
    if (!ALLOWS_REPLY[mode]) this.pendingReplies.clear()
    if (!ALLOWS_URGENT[mode]) return []
    const urgent = urgentEventsOf(view, snapshot.answers === true)
    if (!ALLOWS_REPLY[mode] || this.pendingReplies.size === 0) return urgent
    const replies = [...this.pendingReplies.values()]
    return [
      ...urgent,
      ...(snapshot.answers ? replies.map((each) => ({ ...each, answers: REPLY })) : replies),
    ]
  }

  private seedBaseline(sessions: readonly SessionRow[], at: number): void {
    this.turns.clear()
    for (const row of sessions) {
      const active = ACTIVE_TURN[row.turn]
      this.turns.set(row.id, {
        turn: row.turn,
        activeSince: active ? at : null,
        fromBaseline: active,
      })
    }
  }

  private advanceSessions(
    sessions: readonly SessionRow[],
    activeSession: string | null,
    focused: boolean,
    allowReply: boolean,
  ): void {
    const at = this.now()
    const present = new Set<string>()
    for (const row of sessions) {
      present.add(row.id)
      const viewing = focused && activeSession === row.id
      this.advanceOne(row, viewing, allowReply, at)
    }
    for (const id of this.turns.keys()) {
      if (present.has(id)) continue
      this.turns.delete(id)
      this.pendingReplies.delete(id)
      this.lastNotified.delete(id)
    }
  }

  private advanceOne(row: SessionRow, viewing: boolean, allowReply: boolean, at: number): void {
    const active = ACTIVE_TURN[row.turn]
    const prev = this.turns.get(row.id)
    if (active) {
      this.pendingReplies.delete(row.id)
      if (prev !== undefined && ACTIVE_TURN[prev.turn]) {
        this.turns.set(row.id, { ...prev, turn: row.turn })
      } else {
        this.turns.set(row.id, { turn: row.turn, activeSince: at, fromBaseline: false })
      }
      return
    }
    if (viewing) this.pendingReplies.delete(row.id)
    if (prev !== undefined && ACTIVE_TURN[prev.turn] && allowReply && !viewing) {
      this.maybeQueueReply(row, prev, at)
    }
    this.turns.set(row.id, { turn: row.turn, activeSince: null, fromBaseline: false })
  }

  private maybeQueueReply(row: SessionRow, prev: TurnRecord, at: number): void {
    const longEnough =
      prev.fromBaseline || (prev.activeSince !== null && at - prev.activeSince >= MIN_REPLY_MS)
    if (!longEnough || STOPPED_BY_PERSON.has(row.stopReason ?? '')) return
    const prevNotified = this.lastNotified.get(row.id)
    if (prevNotified !== undefined && at - prevNotified < COOLDOWN_MS) return
    this.lastNotified.set(row.id, at)
    this.pendingReplies.set(row.id, replyNotice(row))
  }
}

function urgentEventsOf(view: ViewState, answers: boolean): WaitingNotice[] {
  return eventsOf({
    sessions: view.sessions,
    terminals: view.terminals.list,
    account: view.account,
    asks: view.devices.asks,
    phase: view.connection.phase,
    keeper: null,
    update: null,
    outdated: view.connection.outdated ?? null,
  })
    .filter((event) => LOOKS[event.kind].urgent)
    .map((event) => (answers ? askedNotice(event, view) : urgentNotice(event)))
}
