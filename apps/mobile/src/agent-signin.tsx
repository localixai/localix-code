/**
 * One sign-in for every agent, the same wherever it opens from (a chat's offer, an agent's row in
 * the agents panel, a server's sheet) and by ACP's sign-in alone: the sheet lists the ways the
 * agent names through localixd, the person picks one, and the agent signs them in. A way it does
 * itself (`auth/login`) may ask for a page to open or a key to type, which the sheet shows; a way
 * that is a program of its own (a terminal way) runs on this phone's server, where the person
 * answers it, when the connected server is one. Once the agent says it is signed in, every place
 * that shows it hears so at once.
 */
import type { Ask, Intent, SignInKind, SignInMethod, ViewState } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import type { PageStore } from '@localix-code/ui'
import { HarnessIcon } from '@localix-code/ui'
import { useEffect, useState, useSyncExternalStore } from 'react'

import type { Connection } from './connections.ts'
import { feel } from './haptics.ts'
import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'
import type { Local } from './local.ts'
import { stageOf } from './signin-stage.ts'
import type { Shown } from './signin-views.tsx'
import { VIEWS } from './signin-views.tsx'

const NO_LOCAL = (): (() => void) => () => undefined

export interface AgentSignInProps {
  readonly store: PageStore
  readonly local: Local | null
  readonly current: Connection
  /** The agent to sign in, by its harness's id; null while the sheet is shut. */
  readonly harness: string | null
  readonly act: (intent: Intent) => void
  readonly close: () => void
}

/** Whether a way can be taken from here: a terminal way only where its program can run. */
const USABLE: {
  readonly [K in SignInKind]: (way: SignInMethod, onPhone: boolean) => boolean
} = {
  agent: () => true,
  terminal: (way, onPhone) => onPhone && way.command !== null,
  other: () => false,
}

/** What localixd says of the agent's sign-in: how it stands, what it asks, why it failed. */
function factsOf(view: ViewState, harness: string) {
  const id = harnessId(harness)
  const asking = view.agents.asking?.id === harness ? view.agents.asking.ask : null
  return {
    signed: (id && view.agents.signedIn[id]) || 'unknown',
    failed: view.agents.failed?.id === harness ? view.agents.failed.message : null,
    asking,
  } as const
}

/** The sign-in's stage and what the person can do at it. */
function useSignIn(props: AgentSignInProps & { readonly harness: string }) {
  const { store, local, current, harness, act } = props
  const { view } = useSyncExternalStore(store.subscribe, store.snapshot)
  const localState = useSyncExternalStore(local?.subscribe ?? NO_LOCAL, () => local?.snapshot())
  const [started, setStarted] = useState(false)
  const server = current.local ?? null
  const onPhone = local !== null && server !== null
  const run = server ? localState?.signIns[server] : undefined
  // Whether the way taken is a program run on this phone: only then is its run this sheet's.
  const [ran, setRan] = useState(false)
  const stage = stageOf({ ...factsOf(view, harness), started, ran, run: ran ? run : undefined })
  const done = started && stage.at === 'done'
  useEffect(() => {
    if (!done) return
    feel('done')
    // An agent signed in by a program of its own: every place that shows it asks again.
    if (ran) act({ type: 'agents.catalog' })
  }, [done, ran, act])
  const begin = (way: SignInMethod): void => {
    feel('choice')
    setStarted(true)
    const id = harnessId(harness)
    // Only a terminal way carries a program to run.
    if (way.command && local && server) {
      setRan(true)
      void local.signIn(server, way.command)
    } else if (id) {
      setRan(false)
      act({ type: 'agent.signin', id, method: way.id })
    }
  }
  const again = (): void => {
    if (local && server && ran) void local.endSignIn(server)
    setRan(false)
    setStarted(false)
  }
  const reply = (ask: Ask, answer: 'accept' | 'decline', values?: Record<string, string>) => {
    const said = values ? { kind: 'form' as const, values } : { kind: answer }
    act({ type: 'answer', session: null, ask: ask.id, answer: said })
  }
  const found = view.connection.harnesses.find((each) => each.id === harness)
  const ways = (found?.signIn ?? []).filter((way) => USABLE[way.kind](way, onPhone))
  const type = local && server && ran ? (text: string) => local.answer(server, text) : null
  return { stage, run: ran ? run : undefined, found, ways, begin, again, reply, type }
}

function Body(props: AgentSignInProps & { readonly harness: string }) {
  const { stage, run, found, ways, begin, again, reply, type } = useSignIn(props)
  const name = found?.name ?? 'this agent'
  const View = VIEWS[stage.at]
  const shown: Shown = {
    name,
    stage,
    lines: run?.lines ?? [],
    ways,
    begin,
    again,
    type,
    reply,
    close: props.close,
  }
  return (
    <div className="flex flex-col gap-5 px-4 pt-2 pb-8">
      <div className="flex items-center gap-3">
        <HarnessIcon svg={found?.icon ?? null} name={name} size={28} />
        <h2 className="m-0 text-[20px] font-semibold">Sign in to {name}</h2>
      </div>
      <View {...shown} />
    </div>
  )
}

export function AgentSignIn(props: AgentSignInProps) {
  const { local, current, harness, close } = props
  const shut = (): void => {
    // A sign-in left half-way in the server ends with the sheet.
    if (local !== null && current.local !== undefined) void local.endSignIn(current.local)
    close()
  }
  return (
    <MobileDrawer
      open={harness !== null}
      onOpenChange={(next) => (next ? undefined : shut())}
      title="Sign in"
      showHeader={false}
      height="auto"
    >
      {harness === null ? null : <Body key={harness} {...props} harness={harness} close={shut} />}
    </MobileDrawer>
  )
}
