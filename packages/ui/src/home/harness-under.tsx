/**
 * What stands under an agent's row in the agents panel besides a sign-in under way
 * (`SignInUnderWay`), so that a row never stands with nothing a person can do: an agent not
 * installed names the program to install where it runs, with the line that installs it when the
 * daemon has one; a sign-in the agent refused says why; and the agent's own sign-in (a way it
 * does itself) that it answered says what came of it: still signed out, or nothing at all from an
 * agent that cannot say, with the way's own hint (some ways only say to run a command) and Try
 * Again. An agent signed in after it shows nothing here: its row says the account.
 */
import type { AgentsView, HarnessView, SignInAsked } from '@localix-code/contracts'
import type { ReactNode } from 'react'

import { useAgents } from '../agents-context.tsx'
import { Button } from '../controls/button.tsx'
import { CopyCommand } from '../controls/copy-command.tsx'
import { useHost } from '../host.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { SignInUnderWay } from './agent-sign-in.tsx'
import { signInStage } from './sign-in-stage.ts'
import { useFarMachine } from './sign-in-run.tsx'

type Ended = NonNullable<AgentsView['signInEnded']>

/** The daemon's states of an agent whose program is not on the machine. */
const MISSING: readonly string[] = ['missing']

/** What the agent said after its own sign-in, by what it was asked (S5). */
const ENDED: { readonly [A in SignInAsked]: (name: string) => ReactNode } = {
  none: () => null,
  asked: () => <ShimmerText>Checking the sign-in…</ShimmerText>,
  said: (name) => `${name} answered, but still says it is signed out.`,
  silent: (name) => `The sign-in finished. ${name} can’t say who is signed in.`,
}

/** Whether the agent is still being asked, and so only Cancel stands under it. */
const WAITS: { readonly [A in SignInAsked]: boolean } = {
  none: false,
  asked: true,
  said: false,
  silent: false,
}

function AgentEnded({ harness, ended }: { readonly harness: HarnessView; readonly ended: Ended }) {
  const host = useHost()
  const away = () => host.post({ type: 'agent.signin.cancel', id: harness.id })
  const again = () => host.post({ type: 'agent.signin', id: harness.id, method: ended.method })
  const hint = harness.signIn.find((way) => way.id === ended.method)?.description ?? null
  return (
    <div className="lx-agents-ask">
      <p className="lx-agents-ask-say" role={WAITS[ended.agent] ? undefined : 'status'}>
        {ENDED[ended.agent](harness.name)}
        {hint && !WAITS[ended.agent] ? <span className="lx-signin-hint">{hint}</span> : null}
      </p>
      <div className="lx-agents-ask-actions">
        {WAITS[ended.agent] ? (
          <Button look="quiet" onClick={away}>
            Cancel
          </Button>
        ) : (
          <>
            <Button look="quiet" onClick={again}>
              Try Again
            </Button>
            <Button look="ink" onClick={away}>
              Done
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

/** A sign-in the agent refused: why, in its own words. */
function Refused({ why }: { readonly why: string }) {
  return (
    <div className="lx-agents-ask">
      <p className="lx-signin-why" role="alert">
        {`The sign-in did not go through: ${why}`}
      </p>
    </div>
  )
}

/** An agent whose program is not on the machine: which one, and the line that installs it. */
function InstallNeeded({ harness }: { readonly harness: HarnessView }) {
  const machine = useFarMachine() ?? 'this machine'
  return (
    <div className="lx-agents-ask">
      <p className="lx-agents-ask-say">{`Install ${harness.command ?? harness.name} on ${machine}.`}</p>
      {harness.install ? (
        <CopyCommand command={harness.install} label="Copy the install line" />
      ) : null}
    </div>
  )
}

/** Everything under an agent's row: what it needs, what came of its sign-in, or the one under way. */
export function HarnessUnder({ harness }: { readonly harness: HarnessView }) {
  const { agents } = useAgents()
  if (MISSING.includes(harness.state)) return <InstallNeeded harness={harness} />
  const stage = signInStage(agents, harness.id)
  const own = agents.terminal?.id === harness.id
  if (stage.at === 'ways' && !own) {
    const ended = agents.signInEnded
    if (ended?.id === harness.id && ended.agent !== 'none')
      return <AgentEnded harness={harness} ended={ended} />
    if (stage.why !== null) return <Refused why={stage.why} />
  }
  return <SignInUnderWay harness={harness} />
}
