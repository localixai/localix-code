/**
 * The last thing an agent may want before it takes a message: its account, or a program of its own
 * that is not on the computer (`AgentMissing`). Its mark and one title, then the agent's own ways in
 * (`AgentSignIn`), the same as wherever an agent is signed in. And, for a phone's start, the moment
 * all of it is ready: the ring closed, one word, and the chat opens by itself.
 */
import type { HarnessView } from '@localix-code/contracts'
import { useEffect } from 'react'

import { HarnessIcon } from '../controls/harness-icon.tsx'
import { AgentMissing } from '../home/agent-missing.tsx'
import { useAgents } from '../agents-context.tsx'
import { AgentSignIn } from '../home/agent-sign-in.tsx'
import { signingIn } from '../home/sign-in-stage.ts'
import { OwnBack } from '../home/sign-in-step.tsx'
import { useHost } from '../host.tsx'
import { feelTouch } from '../lib/feel.ts'
import { StartRing } from './start-ring.tsx'
import type { StartHead } from './start-screen.tsx'
import { StartScreen } from './start-screen.tsx'

interface OfAgent {
  readonly head: StartHead
  readonly harness: HarnessView
  /** Its name and mark as it was offered. */
  readonly name: string
  readonly icon: string | null
}

/** The head while a sign-in is under way: its Back stops that and stays at the ways; the next leaves. */
function useStopFirst(head: StartHead, { id }: HarnessView): readonly [StartHead, boolean] {
  const { agents } = useAgents()
  const host = useHost()
  const under = signingIn(agents, id)
  if (!under) return [head, false]
  return [{ ...head, back: () => host.post({ type: 'agent.signin.cancel', id }) }, true]
}

export function AgentAccount(props: OfAgent & { readonly lacks: 'missing' | 'account' }) {
  const { harness, name, lacks } = props
  const signs = lacks === 'account'
  const [head, under] = useStopFirst(props.head, harness)
  return (
    <StartScreen
      at={lacks}
      order={2}
      head={head}
      mark={<HarnessIcon svg={props.icon ?? harness.icon} name={name} size={40} />}
      title={signs ? `Sign In to ${name}` : `${name} Needs One More Thing`}
      {...(signs && !under ? { lead: 'Use the account you have. This is the last step.' } : {})}
    >
      <div className="lx-begin-account">
        {signs ? (
          <OwnBack.Provider value={head.back !== undefined}>
            <AgentSignIn harness={harness} lead={null} />
          </OwnBack.Provider>
        ) : (
          <AgentMissing harness={harness} />
        )}
      </div>
    </StartScreen>
  )
}

/** All is ready, said once. `done` comes as the ring has been seen closed. */
export function AgentReady(props: OfAgent & { readonly done: () => void }) {
  const { harness, name, done } = props
  useEffect(() => feelTouch('success'), [])
  return (
    <StartScreen
      at="ready"
      order={3}
      head={props.head}
      moment
      mark={
        <StartRing share={1} label="Ready" done>
          <HarnessIcon svg={props.icon ?? harness.icon} name={name} size={48} />
        </StartRing>
      }
      title={`${name} Is Ready`}
      lead="Opening your first chat"
    >
      {/* The pause is a fade that goes nowhere: its end is the event that opens the chat. */}
      <span className="lx-begin-pause" aria-hidden="true" onAnimationEnd={done} />
    </StartScreen>
  )
}
