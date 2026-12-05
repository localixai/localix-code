/**
 * How a harness in the agents panel is signed in or out: Sign Out once signed in; the host's own
 * sign-in where it has one (the phone); else the ways the harness named (ACP's auth methods).
 * One way is a Sign In button; several (a provider each) are one Sign In that opens a list of
 * them, filtered when long. A way the harness does itself posts `agent.signin`; a program of its
 * own (a terminal way) is run by a host that can (`agent.signin.run`), and is not offered elsewhere.
 */
import type { AgentsView, HarnessView, SignInKind, SignInMethod } from '@localix-code/contracts'

import { useState } from 'react'

import { useCan } from '../abilities.tsx'
import { Button } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { Menu } from '../controls/menu.tsx'
import { useHost } from '../host.tsx'
import { useSlots } from '../slots.tsx'

const STARTS: { readonly [K in SignInKind]: (way: SignInMethod, runs: boolean) => boolean } = {
  agent: () => true,
  terminal: (way, runs) => runs && way.command !== null,
  other: () => false,
}

interface Props {
  readonly harness: HarnessView
  readonly agents: AgentsView
}

export function HarnessSignIn({ harness, agents }: Props) {
  const host = useHost()
  const runs = useCan('agent.signin.run')
  const own = useSlots().signIn?.(harness.id) ?? null
  const locked = agents.busy !== null
  const ways = harness.signIn.filter((way) => STARTS[way.kind](way, runs))
  const start = (way: SignInMethod) =>
    host.post(
      way.command
        ? { type: 'agent.signin.run', id: harness.id, command: way.command }
        : { type: 'agent.signin', id: harness.id, method: way.id },
    )
  if (agents.signedIn[harness.id] === 'authenticated')
    return <SignOut harness={harness} locked={locked} />
  const label = `Sign in to ${harness.name}`
  if (own)
    return (
      <Button aria-label={label} disabled={locked} onClick={own}>
        Sign In
      </Button>
    )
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
