/**
 * How a harness in the agents panel is signed in or out: Sign Out once signed in; else the ways
 * that start here (`useWays`: the agent's own, a program a host runs). One
 * way is a Sign In button; several (a provider each) are one Sign In that opens a list of them,
 * filtered when long. The sign-in under way is drawn under the row (`SignInUnderWay`), with its
 * Cancel.
 */
import type { AgentsView, HarnessView } from '@localix-code/contracts'
import { busyWith } from '@localix-code/contracts'

import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { Menu } from '../controls/menu.tsx'
import { useHost } from '../host.tsx'
import { useWays } from './agent-sign-in.tsx'

interface Props {
  readonly harness: HarnessView
  readonly agents: AgentsView
}

export function HarnessSignIn({ harness, agents }: Props) {
  // Only its own change holds its sign-in: another agent signing in is replaced, not waited on.
  const locked = busyWith(agents, harness.id) !== null
  const { ways, start } = useWays(harness)
  if (agents.signedIn[harness.id] === 'authenticated')
    return <SignOut harness={harness} locked={locked} />
  const label = `Sign in to ${harness.name}`
  const [only] = ways
  if (only === undefined) return null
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

/** Sign Out, asked first: signing in again takes the browser or a key. */
function SignOut(props: { readonly harness: HarnessView; readonly locked: boolean }) {
  const { harness, locked } = props
  const host = useHost()
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Button
        aria-label={`Sign out of ${harness.name}`}
        disabled={locked}
        onClick={() => setAsking(true)}
      >
        Sign Out
      </Button>
      <Dialog
        open={asking}
        tone="neutral"
        icon="shield"
        title={`Sign out of ${harness.name}?`}
        detail="Its chats stay. Signing in again takes its browser page or a key."
        yes="Sign Out"
        onYes={() => {
          setAsking(false)
          host.post({ type: 'agent.signout', id: harness.id })
        }}
        onClose={() => setAsking(false)}
      />
    </>
  )
}
