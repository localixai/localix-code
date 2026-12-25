/**
 * The Event Center's one list (docs/ui.md "Menus, suggestions and notices"): what waits for the
 * person, gathered whole from what the page is told each time it changes, from its owners. It keeps
 * nothing of its own, so it is the same after a reload as its owners are. The signs read from it
 * never have a source of their own: the bell's dot (something wants the person) or its ring (work
 * going on). What an event is (`EventKind`) says its section, its tone and whether it wants the
 * person; where it leads says what its row brings in front. Pure.
 */
import type {
  AccessAskView,
  LocalixAccountView,
  OutdatedView,
  Phase,
  SessionRow,
  TerminalEntry,
  TurnState,
} from '@localix-code/contracts'

import type { AppUpdateState } from '../home/app-updates.ts'
import type { KeeperTold } from '../home/keeper.ts'
import { DOWN } from '../home/connection-face.ts'
import { folderName } from '../lib/paths.ts'
import { sessionTitle } from '../lib/session-facts.ts'
import type { EventKind, WindowEvent } from './event-kinds.ts'
import { chatKey, EVENT_KINDS, LOOKS } from './event-kinds.ts'
import { terminalEvents } from './terminal-events.ts'
import { updateEvents } from './update-events.ts'

export type { EventLead, WindowEvent } from './event-kinds.ts'
export { LOOKS } from './event-kinds.ts'

/** What the center is gathered from: the page's view and, where the host keeps localixd, its
 *  keeper; where the host's app takes its own updates, where they stand. */
export interface EventSources {
  readonly sessions: readonly SessionRow[]
  readonly terminals: readonly TerminalEntry[] | null
  readonly account: LocalixAccountView
  /** The devices asking this machine's owner for what their grant leaves to them. */
  readonly asks: readonly AccessAskView[]
  /** Null where the window has no computer at all: then there is no connection to check. */
  readonly phase: Phase | null
  readonly keeper: KeeperTold | null
  readonly update: AppUpdateState | null
  /** The daemon answering is an older `serve` kept for its work; null when it is current. */
  readonly outdated: OutdatedView | null
}

const chatEvents = (sessions: readonly SessionRow[]): WindowEvent[] =>
  sessions
    .filter((row) => ASKS[row.turn])
    .map((row) => ({
      key: chatKey(row.id, 'ask'),
      kind: 'ask',
      title: sessionTitle(row),
      detail: folderName(row.cwd),
      lead: { to: 'chat', id: row.id },
    }))

/** Each device's ask as a row: it waits for a yes on this machine, and its row shows the
 *  question again (`joins`) whether it was put away or never seen. */
const askEvents = (asks: readonly AccessAskView[]): WindowEvent[] =>
  asks.map((ask) => ({
    key: `ask:${ask.id}`,
    kind: 'waiting',
    title: `${ask.device} asks for ${ASKED_FOR[ask.capability] ?? ask.capability}`,
    detail: 'Access',
    lead: { to: 'joins' },
  }))

/** What an ask is for, in a row's few words. */
const ASKED_FOR: Readonly<Record<string, string>> = {
  'terminals.shell': 'a terminal',
  'sessions.start': 'sessions',
  'files.write': 'changing files',
  'git.write': 'changing Git',
}

const accountEvents = (account: LocalixAccountView, phase: Phase | null): WindowEvent[] => {
  const daemon = { to: 'daemon' } as const
  const events: WindowEvent[] = account.requests.map((request) => ({
    key: `join:${request.rid}`,
    kind: 'waiting',
    title: `${request.name} wants to join`,
    detail: 'Localix Account',
    lead: { to: 'joins' },
  }))
  if (account.problem !== null)
    events.push({
      key: 'account',
      kind: 'waiting',
      title: account.problem,
      detail: 'Localix Account',
      lead: daemon,
    })
  if (phase !== null && DOWN[phase])
    events.push({
      key: 'connection',
      kind: 'waiting',
      title: 'Check the connection to the computer',
      detail: 'This Computer',
      lead: daemon,
    })
  return events
}

const keeperEvents = (told: KeeperTold | null): WindowEvent[] => {
  const settings = { to: 'settings' } as const
  if (told === null) return []
  if (told.installing !== null)
    return [
      {
        key: `keeper:installing:${told.installing}`,
        kind: 'working',
        title: 'Updating…',
        detail: 'This Computer',
        lead: settings,
      },
    ]
  if (told.failed !== null)
    return [
      {
        key: `keeper:failed:${told.failed}`,
        kind: 'unupdated',
        title: told.failed,
        detail: 'This Computer',
        lead: settings,
      },
    ]
  return []
}

/** What an older `serve` kept says of restarting it, by how idle it was: one that runs work is
 *  restarted when that is done, since a restart ends it. */
const RESTART_WORDS: {
  readonly [I in OutdatedView['idle']]: (serve: string | null, acp: string) => string
} = {
  no: (serve) =>
    `You have ${serve ?? 'an older one'}, which runs work now. Restart it when that is done.`,
  unknown: (serve, acp) =>
    `${serve === null ? 'An older one runs' : `You have ${serve}`}. Restart it to use ${acp}.`,
  yes: (serve, acp) =>
    `${serve === null ? 'An older one runs' : `You have ${serve}`}. Restart it to use ${acp}.`,
}

/** An older localixd kept for its work (TERM-133): its row leads to localixd's panel, whose
 *  Restart starts the newer one; never a restart from the row, which would end that work. */
const outdatedEvents = (outdated: OutdatedView | null): WindowEvent[] =>
  outdated === null
    ? []
    : [
        {
          key: `daemon:outdated:${outdated.serve ?? ''}:${outdated.acp}:${outdated.idle}`,
          kind: 'update',
          title: 'An update is ready',
          detail: RESTART_WORDS[outdated.idle](outdated.serve, outdated.acp),
          lead: { to: 'daemon' },
        },
      ]

const RANK = new Map<EventKind, number>(EVENT_KINDS.map((kind, at) => [kind, at]))
const rankOf = (event: WindowEvent) => RANK.get(event.kind) ?? EVENT_KINDS.length

/** Every event now, by section (what wants the person first), each section in its owner's order. */
export function eventsOf(sources: EventSources): readonly WindowEvent[] {
  return [
    ...chatEvents(sources.sessions),
    ...accountEvents(sources.account, sources.phase),
    ...askEvents(sources.asks),
    ...terminalEvents(sources.terminals ?? []),
    ...keeperEvents(sources.keeper),
    ...outdatedEvents(sources.outdated),
    ...updateEvents(sources.update),
  ].toSorted((one, other) => rankOf(one) - rankOf(other))
}

/** The bell's sign: the dot while something wants the person, else the ring while work goes on. */
export function bellSign(events: readonly WindowEvent[]): 'dot' | 'ring' | null {
  if (events.some((event) => LOOKS[event.kind].urgent)) return 'dot'
  return events.some((event) => GOES_ON[event.kind]) ? 'ring' : null
}

/** Whether an event is work going on, which the bell's ring says. */
const GOES_ON: { readonly [K in EventKind]: boolean } = {
  ask: false,
  waiting: false,
  said: false,
  failed: false,
  command: false,
  finished: false,
  update: false,
  unupdated: false,
  working: true,
}

/** Whether a chat's turn has a question open to the person. */
const ASKS: { readonly [T in TurnState]: boolean } = { idle: false, running: false, waiting: true }
