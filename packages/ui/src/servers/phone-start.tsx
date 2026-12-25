/**
 * A start on a phone, the whole screen from the first question to the first chat (TERM-182): the
 * agent is chosen first, before there is a computer to ask; then one wait brings all of it, the
 * phone's own Linux and the agent in it; then the agent's sign-in; and only then "ready", said once.
 * No window stands around it: there is none yet. What the person chose is the app's to keep
 * (`choice`), and the place on the way is read from what is true (`start-line.ts`), so the app
 * closed in the middle comes back to it. What the phone does goes on behind any of the screens.
 */
import type {
  HarnessId,
  PhoneServer,
  PhoneServers,
  RegistryAgentView,
} from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { Button } from '../controls/button.tsx'
import { AgentAccount, AgentReady } from '../first-run/agent-account.tsx'
import { AgentChoice } from '../first-run/agent-choice.tsx'
import { AgentComing } from '../first-run/agent-coming.tsx'
import { FIRST_AGENT_FLAG } from '../first-run/agent-need.ts'
import type { FirstRow } from '../first-run/agent-rows.ts'
import { firstRows } from '../first-run/agent-rows.ts'
import { useStartLine } from '../first-run/agent-step.tsx'
import { FirstHint } from '../first-run/first-parts.tsx'
import type { StartAt } from '../first-run/start-line.ts'
import { startAt } from '../first-run/start-line.ts'
import type { StartHead } from '../first-run/start-screen.tsx'
import { StartScreen } from '../first-run/start-screen.tsx'
import { feelTouch } from '../lib/feel.ts'
import type { PageStore } from '../page/store.ts'
import { UiScope } from '../scope.tsx'
import { usePageSnapshot } from '../workspace/snapshot.ts'
import { attempt } from './attempt.ts'
import { RemoveServer } from './server-asks.tsx'
import { whyOf } from './server-words.ts'

/** The steps a person counts: the agent, what it needs, its account. */
const STEPS = 3

export interface PhoneStartProps {
  readonly servers: PhoneServers
  /** The server being made; null before the agent is chosen. */
  readonly server: PhoneServer | null
  /** The window's store on it, once it runs. */
  readonly store: PageStore | null
  /** The agents a new server offers, as its localixd would tell them. */
  readonly offered: readonly RegistryAgentView[]
  /** The agent chosen, and the server it is chosen for. */
  readonly wanted: HarnessId | null
  readonly choice: (next: { readonly agent: HarnessId | null; readonly server?: string }) => void
  /** Where a computer of the person's is taken instead, on a page of its own. */
  readonly computer?: ReactNode
  /** The way out before anything is chosen: the sign-in, or the window there is. */
  readonly back?: (() => void) | undefined
  /** Opens the window; the chat is with the agent. */
  readonly done: () => void
}

/** The screen of a computer taken instead. */
function Instead(props: { readonly back: () => void; readonly children: ReactNode }) {
  return (
    <StartScreen
      at="computer"
      order={1}
      head={{ back: props.back }}
      title="Use Your Computer"
      lead="Agents work there, and you steer them from this phone."
    >
      <div className="lx-begin-ways">{props.children}</div>
    </StartScreen>
  )
}

/** The first question, and the press that begins everything. */
function First(props: PhoneStartProps & { readonly instead: () => void }) {
  const { servers, server, offered, choice } = props
  const [chosen, choose] = useState<HarnessId | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const go = (row: FirstRow): void => {
    if (server !== null) {
      if (server.phase === 'stopped' || server.phase === 'failed') attempt(servers.start(server.id))
      return choice({ agent: row.id })
    }
    setBusy(true)
    setSaid(null)
    servers.create().then(
      (made) => choice({ agent: row.id, server: made.id }),
      (error: unknown) => {
        setBusy(false)
        setSaid(whyOf(error))
        feelTouch('error')
      },
    )
  }
  return (
    <AgentChoice
      head={{ back: props.back, step: { at: 1, of: STEPS } }}
      lead="It works right on this phone. You can add others later."
      rows={firstRows({ available: offered }, [])}
      waits={false}
      chosen={chosen}
      choose={choose}
      go={go}
      busy={busy}
      note={
        said === null ? (
          <FirstHint>A small Linux comes with it. Best on Wi-Fi.</FirstHint>
        ) : (
          <FirstHint problem>{said}</FirstHint>
        )
      }
      other={
        props.computer === undefined ? null : (
          <Button block onClick={props.instead}>
            Use a Computer Instead
          </Button>
        )
      }
    />
  )
}

/** The wait, and the ways on where it stopped. */
function Brought(
  props: PhoneStartProps & {
    readonly at: Extract<StartAt, { at: 'coming' }>
    readonly row: FirstRow
    readonly head: StartHead
    readonly add: () => void
  },
) {
  const { servers, server, at, row, choice } = props
  const [leaving, setLeaving] = useState(false)
  const again = (): void => {
    if (at.stopped?.what === 'agent') return props.add()
    if (server !== null) attempt(servers.start(server.id))
  }
  return (
    <>
      <AgentComing
        head={props.head}
        name={row.name}
        icon={row.icon}
        coming={at}
        again={again}
        other={
          at.stopped?.what === 'agent' ? (
            <Button block onClick={() => choice({ agent: null })}>
              Choose Another Agent
            </Button>
          ) : (
            <Button block onClick={() => setLeaving(true)}>
              Remove and Start Over
            </Button>
          )
        }
      />
      {server === null ? null : (
        <RemoveServer
          open={leaving}
          servers={servers}
          id={server.id}
          name={server.name}
          removed={() => choice({ agent: null })}
          close={() => setLeaving(false)}
        />
      )}
    </>
  )
}

const none = () => () => undefined

/** The agent is on the phone: its account, or that all is ready. */
function Here(
  props: Pick<PhoneStartProps, 'choice' | 'done'> & {
    readonly at: Exclude<StartAt, { at: 'choose' | 'coming' }>
    readonly store: PageStore
    readonly row: FirstRow
  },
) {
  const { at, store, row, choice, done } = props
  const { view } = usePageSnapshot(store)
  const step = { at: STEPS, of: STEPS }
  /** Leaves for the chat, with the agent it is with; put off is kept by the computer, so its window
   *  does not ask the same again. */
  const open = (put: boolean): void => {
    store.host.post({ type: 'draft.agent', id: at.harness.id })
    if (put) store.host.post({ type: 'flag', name: FIRST_AGENT_FLAG, on: true })
    done()
  }
  const agent = { harness: at.harness, name: row.name, icon: row.icon }
  return (
    <UiScope state={view} host={store.host} place="editor">
      {at.at === 'ready' ? (
        <AgentReady {...agent} head={{ step }} done={() => open(false)} />
      ) : (
        <AgentAccount
          {...agent}
          lacks={at.at}
          head={{ back: () => choice({ agent: null }), step, later: () => open(true) }}
        />
      )}
    </UiScope>
  )
}

/** Where the start stands on this phone, and the agent chosen as it was offered. */
function usePlace(props: PhoneStartProps) {
  const { server, store, offered, wanted } = props
  const view = useSyncExternalStore(store?.subscribe ?? none, () => store?.snapshot().view ?? null)
  const row = firstRows({ available: offered }, []).find((each) => each.id === wanted) ?? null
  const add = (): void => {
    if (wanted !== null) store?.host.post({ type: 'agent.add', id: wanted, force: false })
  }
  const now = startAt({
    wanted: row === null ? null : wanted,
    name: row?.name ?? '',
    carried: offered.some((each) => each.id === wanted && each.added),
    ahead: { server },
    view: server?.phase === 'running' ? view : null,
  })
  return { row, add, at: useStartLine(now, wanted, add) }
}

/** Takes the phone's setup up again as the start opens on one at rest: the app was closed in the
 *  middle of it, and opening it is asking it to go on. One stopped later waits for its Continue. */
function useTakenUp({ servers, server, wanted }: PhoneStartProps): void {
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    if (server?.phase === 'stopped' && wanted !== null) attempt(servers.start(server.id))
  }, [servers, server, wanted])
}

export function PhoneStart(props: PhoneStartProps) {
  const { store, choice } = props
  useTakenUp(props)
  const [instead, setInstead] = useState(false)
  const { row, add, at } = usePlace(props)
  if (at.at === 'choose' || row === null)
    return instead ? (
      <Instead back={() => setInstead(false)}>{props.computer}</Instead>
    ) : (
      <First {...props} instead={() => setInstead(true)} />
    )
  if (at.at === 'coming') {
    const head = { back: () => choice({ agent: null }), step: { at: 2, of: STEPS } }
    return <Brought {...props} at={at} row={row} head={head} add={add} />
  }
  return store === null ? null : (
    <Here at={at} store={store} row={row} choice={choice} done={props.done} />
  )
}
