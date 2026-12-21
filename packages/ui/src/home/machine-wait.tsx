/**
 * The one owner of why a place that reads the computer has nothing yet (TERM-150): the home's
 * Recent, the side's chats and projects, a new chat's middle, the composer's place, a chat's
 * history and Settings' sections all read it here, never the connection alone. A skeleton is right
 * only while an answer is on its way: the connection is starting, or mending a drop by itself (its
 * own next attempt bounds it, no timer here). Once the host's list says the computer cannot answer
 * (its remote access off, offline, an older version, this device not let in), or the connection
 * stopped for good, the place says what is true and the one thing to do, quietly, in the words of
 * `machine-words.ts`; on a browser on that very computer, Open Localix Code under them, the app's
 * own link to its Remote Access; and where the host has another computer that is ready, Use
 * <its name>, the host's own switch to it. The value is worked out once, where the ui's scope has the state
 * and the host's machines (`scope.tsx`), and every place takes it from the context.
 */
import type {
  ComputerState,
  ComputerStateKind,
  ConnectionView,
  Phase,
} from '@localix-code/contracts'
import { answersNow, APP_REMOTE_LINK } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'

import { Button, LinkButton } from '../controls/button.tsx'
import type { MachineEntry, MachineWay } from '../machines/machine-list.ts'
import { ago } from './app-updates.ts'
import { WAIT_WORDS } from './machine-words.ts'

/** Why a place has nothing yet: the computer answers (`here`), an answer is on its way (`wait`),
 *  or it would wait for nothing, and says why (`quiet`). */
export type Waiting =
  | { readonly at: 'here' }
  | { readonly at: 'wait' }
  | {
      readonly at: 'quiet'
      readonly title: string
      readonly hint: string
      readonly act?: { readonly label: string; readonly run: () => void }
      /** A page of this very computer opens Localix Code on it, at Settings › This Computer. */
      readonly link?: { readonly label: string; readonly href: string }
      /** The words are the computer's state as the host's list says it, not the connection's. */
      readonly listed?: true
    }

export interface WaitingFacts {
  readonly connection: ConnectionView
  /** The computer the window is on, as its host lists it; none where the host lists none. */
  readonly entry: MachineEntry | undefined
  /** What this device is called ("This browser"), for a request to be let in. */
  readonly self: string
  readonly now: number
  /** Brings this device's request to be let in back on screen, where the host has one. */
  readonly join?: () => void
  /** The host's other computers and its way to switch to one (`MachinesSlot.pick`): one that is
   *  ready is offered by name while this one cannot answer. */
  readonly others?: {
    readonly list: readonly MachineEntry[]
    readonly pick: (id: string) => void
  }
}

/** Whether a phase waits on an answer still to come (`starting`), or has one (`ready`). */
const COMING: { readonly [P in Phase]: boolean } = {
  starting: true,
  ready: false,
  missing: false,
  failed: false,
  stopped: false,
}

/** The states whose one thing to do is Localix Code on that computer: turn remote access on, or
 *  open it at all. */
const IN_THE_APP: { readonly [K in ComputerStateKind]: boolean } = {
  ready: false,
  remote_off: true,
  offline: true,
  needs_update: false,
  joining: false,
  not_let_in: false,
}

/** The ways that are a page on that very computer (a browser reaching it by its loopback port,
 *  found by the knock it makes there): only there does a link into the app open it. */
const ON_IT: { readonly [W in MachineWay]: boolean } = {
  this: false,
  phone: false,
  local: true,
  direct: false,
  relay: false,
}

const OPEN_APP = { label: 'Open Localix Code', href: APP_REMOTE_LINK } as const

/** The press a quiet place offers: this device's request brought back where the state has one,
 *  else another computer of the host's that is ready, by its name. */
function actOf(facts: WaitingFacts, said: { readonly act?: string }) {
  const { join, others, entry } = facts
  if (said.act && join) return { label: said.act, run: join }
  const ready = others?.list.find(
    (other) => other.id !== entry?.id && other.state !== undefined && answersNow(other.state),
  )
  return ready && others ? { label: `Use ${ready.name}`, run: () => others.pick(ready.id) } : null
}

/** The host's word for the computer, when it says the computer cannot answer now. */
function listed(facts: WaitingFacts, state: ComputerState | undefined): Waiting | null {
  if (state === undefined || facts.entry === undefined) return null
  const words = WAIT_WORDS[state.kind]
  if (words === null) return null
  const seen = 'seen' in state && state.seen !== null ? ago(state.seen, facts.now) : null
  const said = words(facts.entry.name, facts.self.toLowerCase(), seen)
  const act = actOf(facts, said)
  const opens = IN_THE_APP[state.kind] && ON_IT[facts.entry.way]
  return {
    at: 'quiet',
    title: said.title,
    hint: said.hint,
    ...(act ? { act } : {}),
    ...(opens ? { link: OPEN_APP } : {}),
    listed: true,
  }
}

export function waitingOf(facts: WaitingFacts): Waiting {
  const { phase, problem } = facts.connection
  if (phase === 'ready') return { at: 'here' }
  const said = listed(facts, facts.entry?.state)
  if (said !== null) return said
  // An older engine than the page speaks is said by its connection before any list knows it.
  if (problem?.actions.includes('install') === true && facts.entry !== undefined)
    return listed(facts, { kind: 'needs_update' }) ?? { at: 'wait' }
  if (COMING[phase] || problem?.passing === true) return { at: 'wait' }
  return { at: 'quiet', title: problem?.title ?? 'Not connected', hint: '' }
}

const WaitContext = createContext<Waiting>({ at: 'wait' })

export const MachineWaitProvider = WaitContext.Provider

/** Why the places of the window have nothing yet, as the scope worked it out. */
function useMachineWait(): Waiting {
  return useContext(WaitContext)
}

/** The computer's state in words where the host's list says it cannot answer now, for a place
 *  that says the computer's state itself (its page in Settings › Computers); null otherwise. */
export function useListedWait(): { readonly title: string; readonly hint: string } | null {
  const waiting = useMachineWait()
  return waiting.at === 'quiet' && waiting.listed === true ? waiting : null
}

/** Whether each kind of waiting would wait for nothing: the computer cannot answer now. */
const AWAY: { readonly [A in Waiting['at']]: boolean } = { here: false, wait: false, quiet: true }

/** Whether the computer the window is on cannot answer now, so a place leads with why rather
 *  than with what it would offer (the home's Open Folder…). */
export function useComputerAway(): boolean {
  return AWAY[useMachineWait().at]
}

/** How much a place says when it would wait for nothing: all of it (a place of its own), its
 *  title (a row's room), or nothing (the composer's foot, while the middle says it). */
type Say = 'all' | 'title' | 'nothing'

/** A place that waits on the computer: its skeleton (`children`) while an answer is on its way,
 *  else why there is nothing, quietly. Where the computer answers it draws its skeleton too: the
 *  place's own answer (its list read) is then what is on its way. A place of another computer
 *  than the window's (its page in the sheet of where the person works) gives its own word, worked
 *  out by `waitingOf` from that computer's connection (`of`). */
export function MachineWait(props: {
  readonly children: ReactNode
  readonly say?: Say
  readonly of?: Waiting | undefined
}) {
  const scoped = useMachineWait()
  const waiting = props.of ?? scoped
  if (waiting.at !== 'quiet') return <>{props.children}</>
  const say = props.say ?? 'all'
  if (say === 'nothing') return null
  if (say === 'title') return <p className="lx-quiet lx-wait-why">{waiting.title}</p>
  return (
    <div className="lx-wait-why" role="status">
      <p className="lx-wait-title">{waiting.title}</p>
      {waiting.hint ? <p className="lx-wait-hint">{waiting.hint}</p> : null}
      {waiting.act ? (
        <Button look="ink" onClick={waiting.act.run}>
          {waiting.act.label}
        </Button>
      ) : null}
      {waiting.link ? (
        <LinkButton look="ink" href={waiting.link.href}>
          {waiting.link.label}
        </LinkButton>
      ) : null}
    </div>
  )
}
