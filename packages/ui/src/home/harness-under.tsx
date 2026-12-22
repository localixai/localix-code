/**
 * What stands under an agent's row in the agents panel besides a sign-in under way
 * (`SignInUnderWay`), so that a row never stands with nothing a person can do: an agent not
 * installed says so on its computer, with how to get it (`AgentMissing`); a sign-in the agent
 * refused says why; and the agent's own sign-in (a way it does itself) that it answered says
 * what came of it: still signed out, or nothing at all from an agent that cannot say, with the
 * way's own hint (some ways only say to run a command) and Try Again. An agent signed in after it shows nothing here: its row says the account.
 */
import type { HarnessView, SignInAsked } from '@localix-code/contracts'
import type { ReactNode } from 'react'

import { useAgents } from '../agents-context.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { SignInUnderWay } from './agent-sign-in.tsx'
import { SignInEnded } from './sign-in-run.tsx'
import { signInStage } from './sign-in-stage.ts'
import { AgentMissing } from './agent-missing.tsx'
import { notInstalled } from './harness-state.ts'

/** What the agent said after its own sign-in, by what it was asked (S5). */
const ENDED: { readonly [A in SignInAsked]: (name: string) => ReactNode } = {
  none: () => null,
  asked: () => <ShimmerText>Checking the sign-in…</ShimmerText>,
  said: (name) => `${name} answered, but still says it is signed out.`,
  silent: (name) => `The sign-in finished. ${name} can’t say who is signed in.`,
}

/** A sign-in the agent refused: why, in its own words. */
function Refused({ why }: { readonly why: string }) {
  return (
    <div className="lx-agents-ask">
      <p className="lx-signin-why" role="alert">
        {`The sign-in did not go through. ${why}`}
      </p>
    </div>
  )
}

/** Everything under an agent's row: what it needs, what came of its sign-in, or the one under way. */
export function HarnessUnder({ harness }: { readonly harness: HarnessView }) {
  const { agents } = useAgents()
  if (notInstalled(harness.state)) return <AgentMissing harness={harness} />
  const stage = signInStage(agents, harness.id)
  const own = agents.terminal?.id === harness.id
  if (stage.at === 'ways' && !own) {
    const ended = agents.signInEnded
    if (ended?.id === harness.id && ended.agent !== 'none') {
      const way = harness.signIn.find((each) => each.id === ended.method)
      return (
        <SignInEnded
          id={harness.id}
          method={ended.method}
          asked={ended.agent}
          say={ENDED[ended.agent](harness.name)}
          hint={way?.description ?? null}
        />
      )
    }
    if (stage.why !== null) return <Refused why={stage.why} />
  }
  return <SignInUnderWay harness={harness} />
}
