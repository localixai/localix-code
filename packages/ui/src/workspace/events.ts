/**
 * The Event Center's one list (docs/ui.md "Menus, suggestions and notices"): what waits for the
 * person, gathered whole from what the page is told each time it changes, from its owners. It keeps
 * nothing of its own, so it is the same after a reload as its owners are. The signs read from it
 * never have a source of their own: the bell's dot (something wants the person) or its ring (work
 * going on), and the status bar's work item (`workOf`). What an event is (`EventKind`) says its
 * section, its tone and whether it wants the person; where it leads says what its row brings in
 * front. Pure.
 */
import type {
  AccessAskView,
  LocalixAccountView,
  OutdatedView,
  Phase,
  SessionRow,
  TerminalEntry,
  TerminalState,
  TurnState,
} from '@localix-code/contracts'

import type { AppUpdateState } from '../home/app-updates.ts'
import type { KeeperTold } from '../home/keeper.ts'
import { folderName, inFolders } from '../lib/paths.ts'
import type { EventKind, EventLead, WindowEvent } from './event-kinds.ts'
import { EVENT_KINDS, LOOKS } from './event-kinds.ts'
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
  readonly phase: Phase
  readonly keeper: KeeperTold | null
  readonly update: AppUpdateState | null
  /** The daemon answering is an older `serve` kept for its work; null when it is current. */
  readonly outdated: OutdatedView | null
}

/** The phases in which localixd cannot be reached until the person looks. */
const UNREACHED: { readonly [P in Phase]: boolean } = {
  starting: false,
  ready: false,
  missing: true,
  failed: true,
  stopped: true,
}

const chatEvents = (sessions: readonly SessionRow[]): WindowEvent[] =>
  sessions
    .filter((row) => ASKS[row.turn])
    .map((row) => ({
      key: `chat:${row.id}:ask`,
      kind: 'ask',
      title: row.title || 'Chat',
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
  'sessions.start': 'work sessions',
  'files.write': 'changing files',
  'git.write': 'changing Git',
}

const accountEvents = (account: LocalixAccountView, phase: Phase): WindowEvent[] => {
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
  if (UNREACHED[phase])
    events.push({
      key: 'connection',
      kind: 'waiting',
      title: 'Check the connection to localixd',
      detail: 'localixd',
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
        title: `Installing localixd ${told.installing}…`,
        detail: 'localixd',
        lead: settings,
      },
    ]
  if (told.failed !== null)
    return [
      {
        key: `keeper:failed:${told.failed}`,
        kind: 'unupdated',
        title: told.failed,
        detail: 'localixd',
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
          title: `localixd ${outdated.acp} is ready`,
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

/** Whether a chat's turn has a question open to the person, or runs. */
const ASKS: { readonly [T in TurnState]: boolean } = { idle: false, running: false, waiting: true }
const RUNS: { readonly [T in TurnState]: boolean } = { idle: false, running: true, waiting: false }
const TERMINAL_WAITS: { readonly [S in TerminalState]: boolean } = {
  blocked: true,
  error: true,
  done: false,
  working: false,
  idle: false,
}

/** The status bar's work item (docs/ui.md "The frame"): the project's chats and terminals at work,
 *  or waiting on the person (those first), and the first of them, which a press brings in front. */
export interface WorkItem {
  readonly waiting: number
  readonly working: number
  readonly first: EventLead
}

/** The work item of the project at `folder`; null while nothing of it works or waits. */
export function workOf(
  sessions: readonly SessionRow[],
  terminals: readonly TerminalEntry[] | null,
  folder: string,
): WorkItem | null {
  const mine = sessions.filter((row) => inFolders(row.cwd, [folder]))
  const ours = (terminals ?? []).filter((entry) => inFolders(entry.cwd, [folder]))
  const waits: EventLead[] = [
    ...mine.filter((row) => ASKS[row.turn]).map((row) => ({ to: 'chat', id: row.id }) as const),
    ...ours
      .filter((entry) => entry.state !== null && TERMINAL_WAITS[entry.state])
      .map((entry) => ({ to: 'terminal', id: entry.id }) as const),
  ]
  const works: EventLead[] = [
    ...mine.filter((row) => RUNS[row.turn]).map((row) => ({ to: 'chat', id: row.id }) as const),
    ...ours
      .filter((entry) => entry.end === null && entry.state !== null && WORKS[entry.state])
      .map((entry) => ({ to: 'terminal', id: entry.id }) as const),
  ]
  const first = waits[0] ?? works[0]
  if (first === undefined) return null
  return { waiting: waits.length, working: works.length, first }
}

const WORKS: { readonly [S in TerminalState]: boolean } = {
  working: true,
  blocked: false,
  error: false,
  done: false,
  idle: false,
}

/** The item's words and its tooltip: "1 waiting" before "2 working", what waits said first. */
export function workWords(item: WorkItem): { readonly words: string; readonly said: string } {
  if (item.waiting > 0)
    return {
      words: `${item.waiting} waiting`,
      said: `${item.waiting} ${item.waiting === 1 ? 'session waits' : 'sessions wait'} for you: show the first`,
    }
  return {
    words: `${item.working} working`,
    said: `${item.working} ${item.working === 1 ? 'session is' : 'sessions are'} at work: show the first`,
  }
}
