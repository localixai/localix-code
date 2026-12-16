/**
 * How a harness in the agents panel is signed in: nothing once it is (Sign Out is the row's menu,
 * `harness-acts.tsx`), nor where this device may not sign agents in; else the ways that start
 * here (`useWays`: the agent's own, a program a host runs). One way is a Sign In button; several
 * (a provider each) are one Sign In that opens a list of them, filtered when long, opened by the
 * row too once a switch of account signed the agent out (`openAsk`). An agent that runs but whose
 * ways the daemon has not told yet offers Check Again, which asks it anew (`agent.check`). What
 * stands under the row is `harness-under.tsx`.
 */
import type { AgentsView, HarnessView } from '@localix-code/contracts'
import { busyWith } from '@localix-code/contracts'

import { Button } from '../controls/button.tsx'
import { Menu } from '../controls/menu.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import { useHost } from '../host.tsx'
import { useWays } from './agent-sign-in.tsx'

/** The daemon's states in which an agent runs, and so can be asked again. */
const RUNS: readonly string[] = ['ready', 'outdated']

interface Props {
  readonly harness: HarnessView
  readonly agents: AgentsView
  /** Whether this device may sign agents in on the machine (`agents.login`). */
  readonly login: boolean
  /** An ask to open the ways' list, from a switch of account. */
  readonly openAsk?: MenuAsk | null
}

export function HarnessSignIn({ harness, agents, login, openAsk }: Props) {
  // Only its own change holds its sign-in: another agent signing in is replaced, not waited on.
  const locked = busyWith(agents, harness.id) !== null
  const { ways, start } = useWays(harness)
  const host = useHost()
  // Signed in, there is nothing to start here: Sign Out is in the row's menu.
  if (!login || agents.signedIn[harness.id] === 'authenticated') return null
  const label = `Sign in to ${harness.name}`
  const [only] = ways
  if (only === undefined) {
    // Asked, and still no way told (the daemon tells them once the agent ran): ask again, never
    // a dead row.
    const asked = Object.hasOwn(agents.signedIn, harness.id)
    if (!asked || !RUNS.includes(harness.state)) return null
    return (
      <Button
        aria-label={`Check ${harness.name} again`}
        disabled={locked}
        onClick={() => host.post({ type: 'agent.check', id: harness.id })}
      >
        Check Again
      </Button>
    )
  }
  if (ways.length === 1)
    return (
      <Button
        aria-label={label}
        title={only.description ?? only.name}
        disabled={locked}
        onClick={() => start(only)}
      >
        Sign In
      </Button>
    )
  return (
    <Menu
      label={label}
      align="end"
      openAsk={openAsk}
      filter="Find a way to sign in"
      entries={ways.map((way) => ({
        id: way.id,
        label: way.name,
        detail: way.description ?? undefined,
      }))}
      pick={(entry) => {
        const way = ways.find((each) => each.id === entry.id)
        if (way) start(way)
      }}
      trigger={(trigger) => (
        <Button {...trigger} aria-label={label} disabled={locked}>
          Sign In
        </Button>
      )}
    />
  )
}
