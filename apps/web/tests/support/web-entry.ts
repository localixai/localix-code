/**
 * The web's host on a test page (bundled by `bun build` for the rig's browser tests, beside
 * transport-relay's own entry): the real `Machines` and `machineHost`, the page's network handed
 * to them, and the page's view of each machine kept by the view's own reducer, as a screen keeps
 * it; the page's moments to doubt its connections handed to them too (`followDoubt`). A test
 * reads of a machine each connection phase the core said in order, the problem's
 * title, whether it was recovering, how often the list was answered, and from the view its tasks,
 * its open sessions with their questions and text, and the terminal shown with its screen's text;
 * `webAct` is a page's intent to a machine's core, `webRead` a read of the task open through the
 * runtime's reader.
 */
import type {
  HostMessage,
  Intent,
  ShownTerminal,
  TaskLink,
  ViewState,
} from '@localix-code/contracts'
import { MAIN_PANE, shownIn } from '@localix-code/contracts'
import { consoleLog, taskReader } from '@localix-code/runtime'
import type { PageClient } from '@localix-code/runtime'
import type { Scope } from '@localix-code/transport-relay'
import { apply, EMPTY_STATE } from '@localix-code/view'

import { followDoubt, followNetwork } from '../../src/host/lifecycle.ts'
import { Machines } from '../../src/host/machines.ts'
import { machineHost, relayConnect } from '../../src/host/relay-host.ts'
import type { Condition } from './waiters.ts'
import { now, Waiters } from './waiters.ts'

/** The rig's ready line, and the token the page uses now. */
interface Rig {
  readonly relay: string
  readonly account: string
  readonly machine: string
  token: string
}

/** What a test follows of a machine as it happens, and the page's view of it. */
interface Kept {
  phases: string[]
  problems: (string | null)[]
  recovering: boolean[]
  /** How many times the session list was answered (read whole or caught up). */
  listed: number
  view: ViewState
  /** The rig's timings' waits on this view (`waiters.ts`). */
  waiters: Waiters
}

const machines = new Machines()
followNetwork(window, machines)
followDoubt(window, machines)
const kept = new Map<string, Kept>()
const hosts = new Map<string, PageClient>()
const readers = new Map<string, ReturnType<typeof taskReader>>()
let rig: Rig | null = null

const scopeOf = (given: Rig): Scope => [
  'http://issuer.test',
  given.account,
  given.relay,
  'localix-web',
]

function watch(machine: string): (message: HostMessage) => void {
  const mine: Kept = {
    phases: [],
    problems: [],
    recovering: [],
    listed: 0,
    view: EMPTY_STATE,
    waiters: new Waiters(),
  }
  kept.set(machine, mine)
  return (message) => {
    if (message.type !== 'ops') return
    for (const op of message.ops) {
      mine.view = apply(mine.view, op)
      if (op.op === 'sessions' && op.listing !== 'loading') mine.listed += 1
      if (op.op !== 'connection') continue
      const { phase, problem, recovering = false } = op.connection
      if (mine.phases.at(-1) !== phase) mine.phases.push(phase)
      if (mine.problems.at(-1) !== (problem?.title ?? null))
        mine.problems.push(problem?.title ?? null)
      if (mine.recovering.at(-1) !== recovering) mine.recovering.push(recovering)
    }
    mine.waiters.tried(mine.view)
  }
}

/** Opens the web's host of the rig's machine (or `to`), as the page would on choosing it. */
function webOpen(given: Rig & { readonly to?: string }): boolean {
  rig = { ...given }
  const machine = given.to ?? given.machine
  const post = watch(machine)
  const host: PageClient = machines.host(scopeOf(given), machine, () =>
    machineHost({
      connect: relayConnect({
        // The rig's page holds the bearer itself, as the app does.
        reach: () => ({ relay: given.relay, token: rig?.token ?? '' }),
        scope: scopeOf(given),
        machine,
        local: null,
      }),
      post,
      copy: () => Promise.resolve(),
      version: '0.0.0',
      log: consoleLog,
      signOut: () => undefined,
    }),
  )
  host.act({ type: 'ready' })
  hosts.set(machine, host)
  return true
}

const at = (machine?: string): string => machine ?? rig?.machine ?? ''

/** A page's intent to the machine's core (the rig's when `machine` is left out). */
function webAct(intent: Intent, machine?: string): void {
  hosts.get(at(machine))?.act(intent)
}

/**
 * A read of the task open, as a page makes it through the runtime's reader, for `epoch`; one
 * reader per machine, so a later read cancels an earlier one of another epoch.
 */
function webRead(task: string, link: TaskLink, epoch: number, machine?: string) {
  const host = hosts.get(at(machine))
  const view = kept.get(at(machine))?.view.tasks.byId[task]
  if (host === undefined || view === undefined) return Promise.resolve(null)
  const reader = readers.get(at(machine)) ?? taskReader(host.request)
  readers.set(at(machine), reader)
  return link.kind === 'file'
    ? reader.file(view, link, epoch)
    : link.kind === 'gitBranch'
      ? reader.branch(view, link, epoch)
      : Promise.resolve(null)
}

/** The text of a screen's rows, one string a row. */
const textOf = (shown: ShownTerminal): string[] =>
  shown.screen.lines.map((row) => row.map((span) => span.text).join(''))

/** What the test reads of `machine` (the rig's when left out), drawn from the page's view. */
function webSeen(machine?: string) {
  const mine = kept.get(at(machine))
  if (mine === undefined) return null
  const { view } = mine
  const sessions = Object.fromEntries(
    Object.values(view.open).map((session) => [
      session.id,
      {
        items: session.items.length,
        open: session.open,
        turn: session.turn,
        asks: session.asks.map((ask) => ask.id),
        texts: session.items.flatMap((item) => (item.kind === 'text' ? [item.markdown] : [])),
      },
    ]),
  )
  const shown = shownIn(view.terminals, MAIN_PANE)
  return {
    phases: mine.phases,
    problems: mine.problems,
    recovering: mine.recovering,
    listed: mine.listed,
    tasks: Object.fromEntries(
      Object.values(view.tasks.byId).map((task) => [
        task.id,
        { title: task.title, revision: task.revision },
      ]),
    ),
    taskViews: view.tasks.byId,
    taskStatus: view.tasks.status,
    sessions,
    shown:
      shown === null
        ? null
        : {
            at: shown.state.at,
            id: 'id' in shown.state ? shown.state.id : null,
            text: textOf(shown).join('\n'),
          },
  }
}

/** A request of the host's own to the machine, as a page's panel makes one. */
function webRequest(method: string, params: unknown, machine?: string): Promise<unknown> {
  const host = hosts.get(at(machine))
  if (host === undefined) return Promise.resolve(null)
  return (host.request as (method: string, params: unknown) => Promise<unknown>)(method, params)
}

/** The moment `condition` holds of `word` in the machine's view. */
function webWait(condition: Condition, word: string, machine?: string): Promise<number> {
  const mine = kept.get(at(machine))
  return mine === undefined
    ? Promise.reject(new Error('no such machine open'))
    : mine.waiters.wait(mine.view, condition, word)
}

/** Ms from the intent sent to `condition` holding of `word`. */
async function webMeasure(intent: Intent, condition: Condition, word: string, machine?: string) {
  const from = now()
  webAct(intent, machine)
  return (await webWait(condition, word, machine)) - from
}

/** Sends `intent` and says when it went. */
function webSend(intent: Intent, machine?: string): number {
  const sent = now()
  webAct(intent, machine)
  return sent
}

/** A wait armed by name, to be read later (`webArmed`), so it is waiting before another page acts. */
const armed = new Map<string, Promise<number>>()
function webArm(name: string, condition: Condition, word: string, machine?: string): void {
  armed.set(name, webWait(condition, word, machine))
}
const webArmed = (name: string): Promise<number> | null => armed.get(name) ?? null

/** Ms from a page with the device's identity opening the machine to the task `title` held. */
async function webColdOpen(given: Rig, root: string, title: string): Promise<number> {
  const from = now()
  webOpen(given)
  webAct({ type: 'tasks.follow', root, shelf: 'active' })
  return (await webWait('taskTitle', title)) - from
}

/** When the page last heard the network come back. */
let online: number | null = null
window.addEventListener('online', () => {
  online = now()
})
const webOnlineAt = (): number | null => online

/** A fresh token came for the rig's account. */
function webToken(token: string): void {
  if (!rig) return
  rig.token = token
  machines.tokenRefreshed(scopeOf(rig))
}

Object.assign(globalThis, {
  webOpen,
  webSeen,
  webToken,
  webAct,
  webRead,
  webRequest,
  webWait,
  webMeasure,
  webColdOpen,
  webOnlineAt,
  webSend,
  webArm,
  webArmed,
})
